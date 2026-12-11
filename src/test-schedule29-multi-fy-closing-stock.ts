/**
 * Regression Test Suite: Schedule 29 Multi-FY Closing Stock Retrieval & PY Carry-Forward
 *
 * Verifies:
 * 1. FY 2025-26 closing stock adjustment appears correctly in Schedule 29 and Note 17.
 * 2. Before FY 2026-27 closing stock is passed:
 *    - FY 2025-26 closing stock carries forward as FY 2026-27 Opening Stock.
 *    - FY 2026-27 Closing Stock is 0 (never reuses PY closing stock as CY closing stock).
 *    - Missing CY closing stock produces an INCOMPLETE_INPUT diagnostic on SCH_29.
 *    - PY comparative column in Note 29 and Income & Expenditure shows FY 2025-26 closing stock & COGS.
 * 3. After FY 2026-27 closing stock adjustment is passed:
 *    - FY 2026-27 Opening Stock remains FY 2025-26 closing stock (not overwritten).
 *    - FY 2026-27 Closing Stock reflects only FY 2026-27 adjustment.
 *    - Schedule 29 calculates Opening + Purchases - Closing accurately.
 *    - PY comparative column in Note 29 and Income & Expenditure continues to show FY 2025-26 closing stock & COGS.
 *    - Incomplete-input warning on SCH_29 clears.
 * 4. Switching between FY 2025-26 and FY 2026-27 (including with a stale FY 2025-26 consolidationRunId)
 *    does not retain stale schedule data or drop FY 2026-27 units/adjustments.
 * 5. Switching reporting units isolates closing stock adjustments strictly per unit.
 * 6. Recomputing the reporting hierarchy multiple times never duplicates adjustments.
 * 7. FY 2025-26 historical figures remain strictly unchanged before and after FY 2026-27 entries.
 */

import Database from 'better-sqlite3';
import { seedStandardFSLIs } from './database';
import { ensureReportingHierarchyTables, generateReportingHierarchyData } from './reporting-hierarchy-engine';
import {
  createClosingStockAdjustment,
  submitAdjustmentForReview,
  approveAdjustment,
  applyAdjustment,
  setUnitType,
} from './adjustments-engine';
import { generateNotesData } from './notes-engine';
import { generateFinancialStatements } from './financial-statement-engine';
import { createExecutiveTestDatabase } from './test-dashboard-executive';

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
}

function createMultiFyTestDb(): Database.Database {
  const db = createExecutiveTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS UnitClassification (
      unit_id TEXT PRIMARY KEY,
      business_type TEXT NOT NULL CHECK(business_type IN ('MANUFACTURING', 'TRADING')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS AdjustmentAudit (
      id TEXT PRIMARY KEY,
      adjustment_id TEXT NOT NULL,
      action TEXT NOT NULL,
      before_status TEXT,
      after_status TEXT,
      details TEXT,
      reason TEXT,
      performed_by TEXT,
      performed_at TEXT NOT NULL
    );
  `);
  const cols = db.prepare('PRAGMA table_info(Adjustment)').all() as Array<{ name: string }>;
  const colSet = new Set(cols.map(c => c.name));
  for (const colDef of [
    'submitted_by TEXT',
    'submitted_at TEXT',
    'approved_by TEXT',
    'approved_at TEXT',
    'rejected_by TEXT',
    'rejected_at TEXT',
    'rejection_reason TEXT',
    'applied_by TEXT',
    'applied_at TEXT',
    'reversed_by TEXT',
    'reversed_at TEXT',
    'reversal_reason TEXT',
    'stock_category TEXT',
  ]) {
    if (!colSet.has(colDef.split(' ')[0])) {
      db.exec(`ALTER TABLE Adjustment ADD COLUMN ${colDef}`);
    }
  }

  seedStandardFSLIs(db);
  ensureReportingHierarchyTables(db);

  // Ensure FY 2025-26 and FY 2026-27 exist
  db.prepare(`
    INSERT OR IGNORE INTO FinancialYear (id, entity_id, year_label, start_date, end_date, created_at)
    VALUES ('fy-2025-26', 'default-entity', '2025-26', '2025-04-01', '2026-03-31', datetime('now'))
  `).run();
  db.prepare(`
    INSERT OR IGNORE INTO FinancialYear (id, entity_id, year_label, start_date, end_date, created_at)
    VALUES ('fy-2026-27', 'default-entity', '2026-27', '2026-04-01', '2027-03-31', datetime('now'))
  `).run();

  return db;
}

function addBatchAndLedger(
  db: Database.Database,
  opts: {
    batchId: string;
    ledgerId: string;
    unitId: string;
    fyId: string;
    ledgerName: string;
    fsliCode: string;
    debit: number;
    credit: number;
  },
) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO ImportBatch (
      id, entity_id, unit_id, financial_year_id, file_name, file_path, file_hash,
      total_rows, ledger_count, total_debit, total_credit, difference, import_timestamp, status
    ) VALUES (?, 'default-entity', ?, ?, 'tb.xlsx', '/tb.xlsx', ?, 10, 5, 0, 0, 0, ?, 'SUCCESS')
  `).run(opts.batchId, opts.unitId, opts.fyId, `hash-${opts.batchId}`, now);

  db.prepare(`
    INSERT OR IGNORE INTO Ledger (id, entity_id, unit_id, ledger_name, active)
    VALUES (?, 'default-entity', ?, ?, 1)
  `).run(opts.ledgerId, opts.unitId, opts.ledgerName);

  db.prepare(`
    INSERT INTO LedgerBalance (id, ledger_id, financial_year_id, import_batch_id, debit, credit, net_balance)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(`lb-${opts.ledgerId}-${opts.fyId}`, opts.ledgerId, opts.fyId, opts.batchId, opts.debit, opts.credit, opts.debit - opts.credit);

  const fsli = db.prepare('SELECT id FROM FSLI WHERE fsli_code = ? LIMIT 1').get(opts.fsliCode) as { id: string } | undefined;
  if (!fsli) throw new Error(`FSLI ${opts.fsliCode} not found`);

  db.prepare(`
    INSERT INTO LedgerMapping (id, ledger_id, financial_year_id, mapped_fsli_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Mapped', ?, ?)
  `).run(`lm-${opts.ledgerId}-${opts.fyId}`, opts.ledgerId, opts.fyId, fsli.id, now, now);

  db.prepare(`
    INSERT INTO LedgerClassification (id, ledger_id, financial_year_id, final_fsli_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Classified', ?, ?)
  `).run(`lc-${opts.ledgerId}-${opts.fyId}`, opts.ledgerId, opts.fyId, fsli.id, now, now);
}

export function runSchedule29MultiFyClosingStockTests(): {
  allPassed: boolean;
  passed: number;
  total: number;
  results: TestResult[];
} {
  const results: TestResult[] = [];
  const record = (name: string, passed: boolean, details: string) => {
    results.push({ name, passed, details });
    console.log(`${passed ? '[PASS]' : '[FAIL]'} ${name} — ${details}`);
  };

  const db = createMultiFyTestDb();

  // Create two Trading units + one Manufacturing unit
  const trdUnitA = 'unit-trd-a';
  const trdUnitB = 'unit-trd-b';
  const mfgUnit = 'unit-mfg-a';

  db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Trading Store Alpha', datetime('now'))`).run(trdUnitA);
  db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Trading Store Beta', datetime('now'))`).run(trdUnitB);
  db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Manufacturing Plant Gamma', datetime('now'))`).run(mfgUnit);

  setUnitType(db, trdUnitA, 'TRADING');
  setUnitType(db, trdUnitB, 'TRADING');
  setUnitType(db, mfgUnit, 'MANUFACTURING');

  // ── FY 2025-26 Data for Trading Store Alpha ───────────────────────────────
  // Opening Stock: 70,000 | Purchases: 200,000 | Sales: 300,000 | Cash: 30,000
  addBatchAndLedger(db, { batchId: 'b-a-25', ledgerId: 'l-a-op', unitId: trdUnitA, fyId: 'fy-2025-26', ledgerName: 'Opening Stock - Trading', fsliCode: 'EXP_TRD_OP_STOCK', debit: 70000, credit: 0 });
  addBatchAndLedger(db, { batchId: 'b-a-25', ledgerId: 'l-a-pur', unitId: trdUnitA, fyId: 'fy-2025-26', ledgerName: 'Purchases - Trading', fsliCode: 'EXP_PUR_STOCK', debit: 200000, credit: 0 });
  addBatchAndLedger(db, { batchId: 'b-a-25', ledgerId: 'l-a-sal', unitId: trdUnitA, fyId: 'fy-2025-26', ledgerName: 'Sales - Trading', fsliCode: 'INC_REV_OPS', debit: 0, credit: 300000 });
  addBatchAndLedger(db, { batchId: 'b-a-25', ledgerId: 'l-a-cash', unitId: trdUnitA, fyId: 'fy-2025-26', ledgerName: 'Cash in Hand', fsliCode: 'CA_CASH_EQUIV', debit: 30000, credit: 0 });

  // Apply FY 2025-26 Closing Stock Adjustment = 90,000
  const adj25 = createClosingStockAdjustment(db, {
    unitId: trdUnitA,
    financialYearId: 'fy-2025-26',
    closingStockValue: 90000,
    stockCategory: 'TRADING_GOODS',
    adjustmentDate: '2026-03-31',
    narration: 'FY 2025-26 Closing Stock Trading Alpha',
  });
  submitAdjustmentForReview(db, adj25.id, 'User');
  approveAdjustment(db, adj25.id, 'Manager');
  applyAdjustment(db, adj25.id, 'Accountant');

  // ── Test 1: FY 2025-26 Closing Stock & COGS ───────────────────────────────
  const notes25Baseline = generateNotesData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'NONE' });
  const n29_25Base = notes25Baseline.notes.find(n => n.noteNumber === 29)!;
  const n17_25Base = notes25Baseline.notes.find(n => n.noteNumber === 17)!;
  const n25_25Base = notes25Baseline.notes.find(n => n.noteNumber === 25)!;
  const t1Pass =
    n29_25Base.lines.find(l => l.lineId === 'n29-op-trd')?.cyAmount === 70000 &&
    n29_25Base.lines.find(l => l.lineId === 'n29-pur')?.cyAmount === 200000 &&
    n29_25Base.lines.find(l => l.lineId === 'n29-cl-trd')?.cyAmount === 90000 &&
    n29_25Base.cyTotal === 180000 &&
    n17_25Base.cyTotal === 90000 &&
    n25_25Base.cyTotal === 0;
  record('Test 1: FY 2025-26 closing stock appears in Schedule 29 & Note 17 (zero in Note 25)', t1Pass,
    `Note29=${n29_25Base.cyTotal}, Cl=${n29_25Base.lines.find(l => l.lineId === 'n29-cl-trd')?.cyAmount}, Note17=${n17_25Base.cyTotal}, Note25=${n25_25Base.cyTotal}`);

  // ── FY 2026-27 TB Data for Trading Store Alpha (NO CY closing stock yet) ──
  // Purchases: 250,000 | Sales: 400,000 | Cash: 150,000 (Opening Stock intentionally carried forward from FY 2025-26!)
  addBatchAndLedger(db, { batchId: 'b-a-26', ledgerId: 'l-a-pur', unitId: trdUnitA, fyId: 'fy-2026-27', ledgerName: 'Purchases - Trading', fsliCode: 'EXP_PUR_STOCK', debit: 250000, credit: 0 });
  addBatchAndLedger(db, { batchId: 'b-a-26', ledgerId: 'l-a-sal', unitId: trdUnitA, fyId: 'fy-2026-27', ledgerName: 'Sales - Trading', fsliCode: 'INC_REV_OPS', debit: 0, credit: 400000 });
  addBatchAndLedger(db, { batchId: 'b-a-26', ledgerId: 'l-a-cash', unitId: trdUnitA, fyId: 'fy-2026-27', ledgerName: 'Cash in Hand', fsliCode: 'CA_CASH_EQUIV', debit: 150000, credit: 0 });

  // ── Test 2: Before FY 2026-27 Closing Stock — Carry-Forward + PY in I&E + Incomplete Warning ──
  const rep26Before = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const notes26Before = generateNotesData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const fs26Before = generateFinancialStatements(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });

  const cogs26Before = rep26Before.calculatedSchedules.tradingCOGS;
  const n29_26Before = notes26Before.notes.find(n => n.noteNumber === 29)!;
  const ie29Before = fs26Before.incomeExpenditure.lines.find(l => l.statementLineId === 'ie-exp-29');
  const hasIncompleteWarning = rep26Before.diagnostics.some(d => d.scheduleCode === 'SCH_29' && d.type === 'INCOMPLETE_INPUT');

  const t2Pass =
    cogs26Before.openingStockTrading === 90000 &&
    cogs26Before.addPurchases === 250000 &&
    cogs26Before.lessClosingStockTrading === 0 &&
    cogs26Before.costOfTradingItemsSold === 340000 &&
    cogs26Before.pyClosingStock === 90000 &&
    cogs26Before.pyCostOfTradingItemsSold === 180000 &&
    n29_26Before.lines.find(l => l.lineId === 'n29-cl-trd')?.pyAmount === 90000 &&
    ie29Before?.pyAmount === 180000 &&
    hasIncompleteWarning;
  record('Test 2: FY 2026-27 before CY closing stock — PY carries forward to CY Op, PY closing stock shows in I&E, CY Cl=0 with INCOMPLETE_INPUT warning', t2Pass,
    `CY(Op=${cogs26Before.openingStockTrading},Pur=${cogs26Before.addPurchases},Cl=${cogs26Before.lessClosingStockTrading},COGS=${cogs26Before.costOfTradingItemsSold}), PY(Cl=${cogs26Before.pyClosingStock},IE29=${ie29Before?.pyAmount}), warn=${hasIncompleteWarning}`);

  // ── Pass FY 2026-27 Closing Stock Adjustment = 120,000 for Trading Store Alpha ──
  const adj26 = createClosingStockAdjustment(db, {
    unitId: trdUnitA,
    financialYearId: 'fy-2026-27',
    closingStockValue: 120000,
    stockCategory: 'TRADING_GOODS',
    adjustmentDate: '2027-03-31',
    narration: 'FY 2026-27 Closing Stock Trading Alpha',
  });
  submitAdjustmentForReview(db, adj26.id, 'User');
  approveAdjustment(db, adj26.id, 'Manager');
  applyAdjustment(db, adj26.id, 'Accountant');

  // ── Test 3: After FY 2026-27 Closing Stock — CY Cl=120k, CY Op=90k, COGS=220k, PY I&E=180k ──
  const rep26After = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const notes26After = generateNotesData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const fs26After = generateFinancialStatements(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });

  const cogs26After = rep26After.calculatedSchedules.tradingCOGS;
  const n29_26After = notes26After.notes.find(n => n.noteNumber === 29)!;
  const n17_26After = notes26After.notes.find(n => n.noteNumber === 17)!;
  const n25_26After = notes26After.notes.find(n => n.noteNumber === 25)!;
  const ie29After = fs26After.incomeExpenditure.lines.find(l => l.statementLineId === 'ie-exp-29');
  const warningCleared = !rep26After.diagnostics.some(d => d.scheduleCode === 'SCH_29' && d.type === 'INCOMPLETE_INPUT');

  const t3Pass =
    cogs26After.openingStockTrading === 90000 &&
    cogs26After.addPurchases === 250000 &&
    cogs26After.lessClosingStockTrading === 120000 &&
    cogs26After.costOfTradingItemsSold === 220000 &&
    cogs26After.pyClosingStock === 90000 &&
    cogs26After.pyCostOfTradingItemsSold === 180000 &&
    n29_26After.lines.find(l => l.lineId === 'n29-cl-trd')?.cyAmount === 120000 &&
    n29_26After.lines.find(l => l.lineId === 'n29-cl-trd')?.pyAmount === 90000 &&
    n17_26After.cyTotal === 120000 &&
    n17_26After.pyTotal === 90000 &&
    n25_26After.cyTotal === 0 &&
    ie29After?.cyAmount === 220000 &&
    ie29After?.pyAmount === 180000 &&
    warningCleared;
  record('Test 3: FY 2026-27 after CY closing stock — Op=90k, Pur=250k, Cl=120k, COGS=220k; PY Cl=90k & I&E=180k', t3Pass,
    `CY(Op=${cogs26After.openingStockTrading},Cl=${cogs26After.lessClosingStockTrading},COGS=${cogs26After.costOfTradingItemsSold}), PY(Cl=${cogs26After.pyClosingStock},IE29=${ie29After?.pyAmount}), Note17(CY=${n17_26After.cyTotal},PY=${n17_26After.pyTotal}), warnCleared=${warningCleared}`);

  // ── Test 4: Switching Reporting Units Isolates Adjustments Strictly ───────
  addBatchAndLedger(db, { batchId: 'b-b-26', ledgerId: 'l-b-pur', unitId: trdUnitB, fyId: 'fy-2026-27', ledgerName: 'Purchases Beta', fsliCode: 'EXP_PUR_STOCK', debit: 50000, credit: 0 });
  addBatchAndLedger(db, { batchId: 'b-b-26', ledgerId: 'l-b-sal', unitId: trdUnitB, fyId: 'fy-2026-27', ledgerName: 'Sales Beta', fsliCode: 'INC_REV_OPS', debit: 0, credit: 50000 });
  const adjB26 = createClosingStockAdjustment(db, {
    unitId: trdUnitB,
    financialYearId: 'fy-2026-27',
    closingStockValue: 15000,
    stockCategory: 'TRADING_GOODS',
    adjustmentDate: '2027-03-31',
    narration: 'FY 2026-27 Closing Stock Trading Beta',
  });
  submitAdjustmentForReview(db, adjB26.id, 'User');
  approveAdjustment(db, adjB26.id, 'Manager');
  applyAdjustment(db, adjB26.id, 'Accountant');

  // Manufacturing unit closing stock must never enter Note 29
  const adjMfg26 = createClosingStockAdjustment(db, {
    unitId: mfgUnit,
    financialYearId: 'fy-2026-27',
    closingStockValue: 60000,
    stockCategory: 'FINISHED_GOODS',
    adjustmentDate: '2027-03-31',
    narration: 'FY 2026-27 Mfg FG Closing Stock',
  });
  submitAdjustmentForReview(db, adjMfg26.id, 'User');
  approveAdjustment(db, adjMfg26.id, 'Manager');
  applyAdjustment(db, adjMfg26.id, 'Accountant');

  const repB = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitB, previousFinancialYearId: 'fy-2025-26' });
  const repA2 = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const repMfg = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: mfgUnit, previousFinancialYearId: 'fy-2025-26' });

  const t4Pass =
    repB.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 15000 &&
    repB.calculatedSchedules.tradingCOGS.openingStockTrading === 0 &&
    repB.calculatedSchedules.tradingCOGS.costOfTradingItemsSold === 35000 &&
    repA2.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 120000 &&
    repA2.calculatedSchedules.tradingCOGS.openingStockTrading === 90000 &&
    repMfg.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 0 &&
    repMfg.calculatedSchedules.stockMovement.totalClosingStock === 60000;
  record('Test 4: Switching reporting units strictly isolates trading & manufacturing adjustments', t4Pass,
    `Beta(Cl=${repB.calculatedSchedules.tradingCOGS.lessClosingStockTrading},Op=${repB.calculatedSchedules.tradingCOGS.openingStockTrading}), Alpha(Cl=${repA2.calculatedSchedules.tradingCOGS.lessClosingStockTrading}), Mfg(N29Cl=${repMfg.calculatedSchedules.tradingCOGS.lessClosingStockTrading},N25Cl=${repMfg.calculatedSchedules.stockMovement.totalClosingStock})`);

  // ── Test 5: Switching FYs with Stale ConsolidationRunId from FY 2025-26 ───
  // Simulate a FY 2025-26 consolidation run that only included trdUnitA (not trdUnitB)
  db.prepare(`
    INSERT INTO ConsolidationRun (
      id, entity_id, financial_year_id, run_number, status, selected_unit_ids, total_units,
      consolidated_debit, consolidated_credit, difference, created_at, updated_at
    ) VALUES ('cr-stale-25', 'default-entity', 'fy-2025-26', 'CR-2025-01', 'Completed', ?, 1, 0, 0, 0, datetime('now'), datetime('now'))
  `).run(JSON.stringify([trdUnitA]));

  const cons26WithStaleRun = generateReportingHierarchyData(db, 'fy-2026-27', {
    scope: 'CONSOLIDATED',
    consolidationRunId: 'cr-stale-25',
    previousFinancialYearId: 'fy-2025-26',
  });
  const t5Pass =
    cons26WithStaleRun.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 135000 && // 120k (Alpha) + 15k (Beta)
    cons26WithStaleRun.calculatedSchedules.tradingCOGS.pyClosingStock === 90000 &&
    cons26WithStaleRun.calculatedSchedules.stockMovement.totalClosingStock === 60000; // Mfg only
  record('Test 5: Switching FYs ignores stale consolidationRunId from another FY and includes all FY 2026-27 units', t5Pass,
    `Cons26(TrdCl=${cons26WithStaleRun.calculatedSchedules.tradingCOGS.lessClosingStockTrading}, PyCl=${cons26WithStaleRun.calculatedSchedules.tradingCOGS.pyClosingStock}, MfgN25Cl=${cons26WithStaleRun.calculatedSchedules.stockMovement.totalClosingStock})`);

  // ── Test 6: Recomputing Hierarchy Never Duplicates Adjustments ────────────
  const recompute1 = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const recompute2 = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'fy-2025-26' });
  const t6Pass =
    recompute1.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 120000 &&
    recompute2.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 120000 &&
    recompute1.calculatedSchedules.tradingCOGS.costOfTradingItemsSold === recompute2.calculatedSchedules.tradingCOGS.costOfTradingItemsSold;
  record('Test 6: Recomputing hierarchy multiple times does not duplicate adjustments', t6Pass,
    `Run1=${recompute1.calculatedSchedules.tradingCOGS.lessClosingStockTrading}, Run2=${recompute2.calculatedSchedules.tradingCOGS.lessClosingStockTrading}`);

  // ── Test 7: Historical FY 2025-26 Figures Remain Strictly Unchanged ───────
  const notes25After = generateNotesData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdUnitA, previousFinancialYearId: 'NONE' });
  const n29_25After = notes25After.notes.find(n => n.noteNumber === 29)!;
  const n17_25After = notes25After.notes.find(n => n.noteNumber === 17)!;
  const t7Pass =
    n29_25After.cyTotal === n29_25Base.cyTotal &&
    n29_25After.lines.find(l => l.lineId === 'n29-cl-trd')?.cyAmount === 90000 &&
    n17_25After.cyTotal === n17_25Base.cyTotal;
  record('Test 7: FY 2025-26 historical figures remain unchanged after FY 2026-27 adjustments', t7Pass,
    `FY25-26 Note29: before=${n29_25Base.cyTotal}, after=${n29_25After.cyTotal}; Note17: before=${n17_25Base.cyTotal}, after=${n17_25After.cyTotal}`);

  const passed = results.filter(r => r.passed).length;
  const allPassed = passed === results.length;
  console.log(`\n=== SCHEDULE 29 MULTI-FY SUMMARY: ${passed}/${results.length} PASSED ===`);
  return { allPassed, passed, total: results.length, results };
}

if (require.main === module) {
  const res = runSchedule29MultiFyClosingStockTests();
  process.exit(res.allPassed ? 0 : 1);
}
