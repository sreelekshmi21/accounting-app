/**
 * Regression Test Suite: Schedule 25 — Net Stock Movement (CY & PY Comparative)
 *
 * Verifies:
 * Test 1: Closing stock ₹1,20,897.89, Opening stock ₹1,09,957.73 → Net increase = ₹10,940.16 (not ₹1,20,897.89).
 * Test 2: Closing stock ₹1,00,000, Opening stock ₹1,20,000 → Net decrease = -₹20,000.
 * Test 3: Closing stock = Opening stock → Net movement = ₹0.
 * Test 4: Multiple manufacturing units (plus WIP & Other categories) aggregated by individual net movements, not closing totals alone.
 * Test 5: Independent PY (FY 2025-26) and CY (FY 2026-27) comparative figures in Schedule 25, Note 25, and Income & Expenditure.
 * Test 6: Recomputing the hierarchy multiple times does not duplicate stock movements.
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

function createSchedule25TestDb(): Database.Database {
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

function applyClosingStock(
  db: Database.Database,
  unitId: string,
  fyId: string,
  value: number,
  category: 'FINISHED_GOODS' | 'WORK_IN_PROGRESS' | 'RAW_MATERIALS',
  date: string,
) {
  const adj = createClosingStockAdjustment(db, {
    unitId,
    financialYearId: fyId,
    closingStockValue: value,
    stockCategory: category,
    adjustmentDate: date,
    narration: `Closing Stock ${category} ${fyId}`,
  });
  submitAdjustmentForReview(db, adj.id, 'User');
  approveAdjustment(db, adj.id, 'Manager');
  applyAdjustment(db, adj.id, 'Accountant');
}

export function runSchedule25StockMovementTests(): {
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

  // ── Test 1: Closing 1,20,897.89 - Opening 1,09,957.73 = +10,940.16 ────────
  {
    const db = createSchedule25TestDb();
    const u1 = 'unit-mfg-t1';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Unit 1', datetime('now'))`).run(u1);
    setUnitType(db, u1, 'MANUFACTURING');

    addBatchAndLedger(db, { batchId: 'b-t1-25', ledgerId: 'l-t1-op', unitId: u1, fyId: 'fy-2025-26', ledgerName: 'Opening Stock Mfg', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 109957.73, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t1-25', ledgerId: 'l-t1-cap', unitId: u1, fyId: 'fy-2025-26', ledgerName: 'Capital', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 109957.73 });
    applyClosingStock(db, u1, 'fy-2025-26', 120897.89, 'FINISHED_GOODS', '2026-03-31');

    const rep = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'UNIT', unitId: u1, previousFinancialYearId: 'NONE' });
    const sm = rep.calculatedSchedules.stockMovement;
    const sch25 = rep.scheduleRows.find(s => s.scheduleCode === 'SCH_25')!;
    const passed =
      sm.totalClosingStock === 120897.89 &&
      sm.totalOpeningStock === 109957.73 &&
      sm.netIncreaseDecreaseTotal === 10940.16 &&
      sch25.cyTotal === 10940.16;
    record('Test 1: Net increase (1,20,897.89 - 1,09,957.73 = 10,940.16)', passed,
      `Cl=${sm.totalClosingStock}, Op=${sm.totalOpeningStock}, Net=${sm.netIncreaseDecreaseTotal}, Sch25=${sch25.cyTotal}`);
  }

  // ── Test 2: Closing 1,00,000 - Opening 1,20,000 = -20,000 (Decrease) ──────
  {
    const db = createSchedule25TestDb();
    const u2 = 'unit-mfg-t2';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Unit 2', datetime('now'))`).run(u2);
    setUnitType(db, u2, 'MANUFACTURING');

    addBatchAndLedger(db, { batchId: 'b-t2-25', ledgerId: 'l-t2-op', unitId: u2, fyId: 'fy-2025-26', ledgerName: 'Opening Stock Mfg', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 120000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t2-25', ledgerId: 'l-t2-cap', unitId: u2, fyId: 'fy-2025-26', ledgerName: 'Capital', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 120000 });
    applyClosingStock(db, u2, 'fy-2025-26', 100000, 'FINISHED_GOODS', '2026-03-31');

    const rep = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'UNIT', unitId: u2, previousFinancialYearId: 'NONE' });
    const sm = rep.calculatedSchedules.stockMovement;
    const passed = sm.totalClosingStock === 100000 && sm.totalOpeningStock === 120000 && sm.netIncreaseDecreaseTotal === -20000;
    record('Test 2: Net decrease (1,00,000 - 1,20,000 = -20,000)', passed,
      `Cl=${sm.totalClosingStock}, Op=${sm.totalOpeningStock}, Net=${sm.netIncreaseDecreaseTotal}`);
  }

  // ── Test 3: Closing == Opening → Net movement = 0 ─────────────────────────
  {
    const db = createSchedule25TestDb();
    const u3 = 'unit-mfg-t3';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Unit 3', datetime('now'))`).run(u3);
    setUnitType(db, u3, 'MANUFACTURING');

    addBatchAndLedger(db, { batchId: 'b-t3-25', ledgerId: 'l-t3-op', unitId: u3, fyId: 'fy-2025-26', ledgerName: 'Opening Stock Mfg', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 75000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t3-25', ledgerId: 'l-t3-cap', unitId: u3, fyId: 'fy-2025-26', ledgerName: 'Capital', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 75000 });
    applyClosingStock(db, u3, 'fy-2025-26', 75000, 'FINISHED_GOODS', '2026-03-31');

    const rep = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'UNIT', unitId: u3, previousFinancialYearId: 'NONE' });
    const sm = rep.calculatedSchedules.stockMovement;
    const passed = sm.totalClosingStock === 75000 && sm.totalOpeningStock === 75000 && sm.netIncreaseDecreaseTotal === 0;
    record('Test 3: Closing equals Opening (75,000 - 75,000 = 0)', passed,
      `Cl=${sm.totalClosingStock}, Op=${sm.totalOpeningStock}, Net=${sm.netIncreaseDecreaseTotal}`);
  }

  // ── Test 4: Multiple Manufacturing Units + WIP Category Aggregated by Net Movement ─
  {
    const db = createSchedule25TestDb();
    const uA = 'unit-mfg-t4a';
    const uB = 'unit-mfg-t4b';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Plant A', datetime('now'))`).run(uA);
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Plant B', datetime('now'))`).run(uB);
    setUnitType(db, uA, 'MANUFACTURING');
    setUnitType(db, uB, 'MANUFACTURING');

    // Unit A: Op FG = 50,000, Cl FG = 80,000 → Net = +30,000
    addBatchAndLedger(db, { batchId: 'b-t4a-25', ledgerId: 'l-t4a-op', unitId: uA, fyId: 'fy-2025-26', ledgerName: 'Opening FG A', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 50000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t4a-25', ledgerId: 'l-t4a-cap', unitId: uA, fyId: 'fy-2025-26', ledgerName: 'Capital A', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 50000 });
    applyClosingStock(db, uA, 'fy-2025-26', 80000, 'FINISHED_GOODS', '2026-03-31');

    // Unit B: Op FG = 70,000, Cl FG = 60,000 → Net = -10,000; Op WIP = 15,000, Cl WIP = 25,000 → Net = +10,000
    addBatchAndLedger(db, { batchId: 'b-t4b-25', ledgerId: 'l-t4b-op', unitId: uB, fyId: 'fy-2025-26', ledgerName: 'Opening FG B', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 70000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t4b-25', ledgerId: 'l-t4b-op-wip', unitId: uB, fyId: 'fy-2025-26', ledgerName: 'Opening WIP B', fsliCode: 'EXP_CHG_INV_OP_WIP', debit: 15000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t4b-25', ledgerId: 'l-t4b-cap', unitId: uB, fyId: 'fy-2025-26', ledgerName: 'Capital B', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 85000 });
    applyClosingStock(db, uB, 'fy-2025-26', 60000, 'FINISHED_GOODS', '2026-03-31');
    applyClosingStock(db, uB, 'fy-2025-26', 25000, 'WORK_IN_PROGRESS', '2026-03-31');

    // Consolidated: Cl = 80k + 60k + 25k = 165k; Op = 50k + 70k + 15k = 135k; Net = +30k (NOT 165k!)
    const repCons = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'CONSOLIDATED', previousFinancialYearId: 'NONE' });
    const sm = repCons.calculatedSchedules.stockMovement;
    const passed =
      sm.categories[0].closingStock === 140000 &&
      sm.categories[0].openingStock === 120000 &&
      sm.categories[0].netIncreaseDecrease === 20000 &&
      sm.categories[1].closingStock === 25000 &&
      sm.categories[1].openingStock === 15000 &&
      sm.categories[1].netIncreaseDecrease === 10000 &&
      sm.totalClosingStock === 165000 &&
      sm.totalOpeningStock === 135000 &&
      sm.netIncreaseDecreaseTotal === 30000;
    record('Test 4: Multi-unit + WIP aggregation uses net movements (+20k FG +10k WIP = +30k)', passed,
      `FG(${sm.categories[0].closingStock}-${sm.categories[0].openingStock}=${sm.categories[0].netIncreaseDecrease}), WIP(${sm.categories[1].closingStock}-${sm.categories[1].openingStock}=${sm.categories[1].netIncreaseDecrease}), TotalNet=${sm.netIncreaseDecreaseTotal}`);
  }

  // ── Test 5 & 6: Independent PY (FY 2025-26) and CY (FY 2026-27) Comparative + Recomputation Idempotency ─
  {
    const db = createSchedule25TestDb();
    const u5 = 'unit-mfg-t5';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Mfg Comparative Unit', datetime('now'))`).run(u5);
    setUnitType(db, u5, 'MANUFACTURING');

    // FY 2025-26 (PY): Opening = 1,09,957.73, Closing = 1,20,897.89 → Net = +10,940.16
    addBatchAndLedger(db, { batchId: 'b-t5-25', ledgerId: 'l-t5-op', unitId: u5, fyId: 'fy-2025-26', ledgerName: 'Opening Stock Mfg', fsliCode: 'EXP_CHG_INV_OP_MFG', debit: 109957.73, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t5-25', ledgerId: 'l-t5-cap', unitId: u5, fyId: 'fy-2025-26', ledgerName: 'Capital', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 109957.73 });
    applyClosingStock(db, u5, 'fy-2025-26', 120897.89, 'FINISHED_GOODS', '2026-03-31');

    // FY 2026-27 (CY): Opening carries forward from FY 2025-26 closing (1,20,897.89), Closing = 1,50,000.00 → Net = +29,102.11
    addBatchAndLedger(db, { batchId: 'b-t5-26', ledgerId: 'l-t5-cash', unitId: u5, fyId: 'fy-2026-27', ledgerName: 'Cash', fsliCode: 'CA_CASH_EQUIV', debit: 50000, credit: 0 });
    addBatchAndLedger(db, { batchId: 'b-t5-26', ledgerId: 'l-t5-cap', unitId: u5, fyId: 'fy-2026-27', ledgerName: 'Capital', fsliCode: 'EQ_CAP_FUND', debit: 0, credit: 50000 });
    applyClosingStock(db, u5, 'fy-2026-27', 150000, 'FINISHED_GOODS', '2027-03-31');

    const rep26 = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: u5, previousFinancialYearId: 'fy-2025-26' });
    const notes26 = generateNotesData(db, 'fy-2026-27', { scope: 'UNIT', unitId: u5, previousFinancialYearId: 'fy-2025-26' });
    const fs26 = generateFinancialStatements(db, 'fy-2026-27', { scope: 'UNIT', unitId: u5, previousFinancialYearId: 'fy-2025-26' });

    const sm = rep26.calculatedSchedules.stockMovement;
    const note25 = notes26.notes.find(n => n.noteNumber === 25)!;
    const ieLine25 = fs26.incomeExpenditure.lines.find(l => l.statementLineId === 'ie-inc-25')!;

    const t5Pass =
      // PY (FY 2025-26) comparative figures
      sm.pyTotalClosingStock === 120897.89 &&
      sm.pyTotalOpeningStock === 109957.73 &&
      sm.pyNetIncreaseDecreaseTotal === 10940.16 &&
      note25.lines.find(l => l.lineId === 'n25-cl-mfg')?.pyAmount === 120897.89 &&
      note25.lines.find(l => l.lineId === 'n25-op-mfg')?.pyAmount === 109957.73 &&
      note25.lines.find(l => l.lineId === 'n25-cl-tot')?.pyAmount === 120897.89 &&
      note25.lines.find(l => l.lineId === 'n25-op-tot')?.pyAmount === 109957.73 &&
      note25.pyTotal === 10940.16 &&
      ieLine25.pyAmount === 10940.16 &&
      // CY (FY 2026-27) figures
      sm.totalOpeningStock === 120897.89 &&
      sm.totalClosingStock === 150000 &&
      sm.netIncreaseDecreaseTotal === 29102.11 &&
      note25.lines.find(l => l.lineId === 'n25-op-mfg')?.cyAmount === 120897.89 &&
      note25.lines.find(l => l.lineId === 'n25-cl-mfg')?.cyAmount === 150000 &&
      note25.cyTotal === 29102.11 &&
      ieLine25.cyAmount === 29102.11;

    record('Test 5: FY 2026-27 comparative shows PY Net = ₹10,940.16 (NOT ₹1,20,897.89) and CY Net = ₹29,102.11', t5Pass,
      `PY(Cl=${sm.pyTotalClosingStock},Op=${sm.pyTotalOpeningStock},Net=${sm.pyNetIncreaseDecreaseTotal},IE=${ieLine25.pyAmount}), CY(Cl=${sm.totalClosingStock},Op=${sm.totalOpeningStock},Net=${sm.netIncreaseDecreaseTotal},IE=${ieLine25.cyAmount})`);

    // Test 6: Recomputing hierarchy does not duplicate stock movements
    const rep26Again = generateReportingHierarchyData(db, 'fy-2026-27', { scope: 'UNIT', unitId: u5, previousFinancialYearId: 'fy-2025-26' });
    const t6Pass =
      rep26Again.calculatedSchedules.stockMovement.netIncreaseDecreaseTotal === 29102.11 &&
      rep26Again.calculatedSchedules.stockMovement.pyNetIncreaseDecreaseTotal === 10940.16;
    record('Test 6: Recomputing hierarchy does not duplicate stock movements', t6Pass,
      `Recomputed CYNet=${rep26Again.calculatedSchedules.stockMovement.netIncreaseDecreaseTotal}, PYNet=${rep26Again.calculatedSchedules.stockMovement.pyNetIncreaseDecreaseTotal}`);
  }

  const passed = results.filter(r => r.passed).length;
  const allPassed = passed === results.length;
  console.log(`\n=== SCHEDULE 25 STOCK MOVEMENT SUMMARY: ${passed}/${results.length} PASSED ===`);
  return { allPassed, passed, total: results.length, results };
}

if (require.main === module) {
  const res = runSchedule25StockMovementTests();
  process.exit(res.allPassed ? 0 : 1);
}
