/**
 * Comprehensive Automated Test Suite: Trading & Manufacturing Closing Stock Routing
 *
 * Verifies the 6 mandatory test scenarios:
 * 1. Manufacturing unit with Raw Materials closing stock -> Note 25
 * 2. Manufacturing unit with Finished Goods closing stock -> Note 25
 * 3. Manufacturing unit with WIP closing stock -> Note 25
 * 4. Trading unit with closing stock of trading goods -> Note 29, NOT Note 25
 * 5. Trading unit with opening stock, purchases, and closing stock -> Note 29 COGS = Opening + Purchases - Closing
 * 6. Mixed consolidated reporting containing manufacturing and trading units:
 *    - Note 25 contains only manufacturing stock movements
 *    - Note 29 contains only trading stock movements
 *    - Note totals reconcile with Trial Balance and Adjustment Engine
 *    - Phase 13 validation passes
 *    - Phase 15 comparative & consolidated reporting shows correct values
 */

import Database from 'better-sqlite3';
import { seedStandardFSLIs } from './database';
import { ensureReportingHierarchyTables, generateReportingHierarchyData } from './reporting-hierarchy-engine';
import {
  createAdjustment,
  createClosingStockAdjustment,
  submitAdjustmentForReview,
  approveAdjustment,
  applyAdjustment,
  reverseAdjustment,
  setUnitType,
  getUnitType,
  realignTradingClosingStockAdjustments,
} from './adjustments-engine';
import { generateFinancialStatements } from './financial-statement-engine';
import { generateNotesData } from './notes-engine';
import { runFinalValidation, VALIDATION_IDS } from './final-validation-engine';
import { createExecutiveTestDatabase } from './test-dashboard-executive';
import { compileUnitConsolidatedReportingData } from './dashboard-reporting-engine';

export interface TestResult {
  scenario: string;
  passed: boolean;
  message: string;
  details?: Record<string, unknown>;
}

function createTestDatabase(): Database.Database {
  const db = createExecutiveTestDatabase();

  db.exec(`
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
    CREATE TABLE IF NOT EXISTS UnitClassification (
      unit_id TEXT PRIMARY KEY,
      business_type TEXT NOT NULL CHECK(business_type IN ('MANUFACTURING', 'TRADING')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const cols = db.prepare("PRAGMA table_info(Adjustment)").all() as Array<{ name: string }>;
  const colSet = new Set(cols.map(c => c.name));
  const missingCols = [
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
  ];
  for (const c of missingCols) {
    const colName = c.split(' ')[0];
    if (!colSet.has(colName)) {
      db.exec(`ALTER TABLE Adjustment ADD COLUMN ${c}`);
    }
  }

  return db;
}

function addTestLedger(
  db: Database.Database,
  id: string,
  unitId: string,
  name: string,
  fsliCode: string,
  debit: number,
  credit: number,
  fyId = 'fy-2025-26'
) {
  const now = new Date().toISOString();
  db.prepare("INSERT OR IGNORE INTO Ledger (id, entity_id, unit_id, ledger_name, active) VALUES (?, 'default-entity', ?, ?, 1)").run(id, unitId, name);
  const batchId = `batch-${unitId}-${fyId}`;
  db.prepare(`
    INSERT OR IGNORE INTO ImportBatch (id, entity_id, unit_id, financial_year_id, file_name, file_path, file_hash, total_rows, ledger_count, total_debit, total_credit, difference, import_timestamp, status)
    VALUES (?, 'default-entity', ?, ?, 'tb.xlsx', '/path/tb.xlsx', 'hash', 10, 10, 500000, 500000, 0, ?, 'SUCCESS')
  `).run(batchId, unitId, fyId, now);

  db.prepare(`
    INSERT OR IGNORE INTO LedgerBalance (id, ledger_id, financial_year_id, import_batch_id, debit, credit)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(`lb-${id}-${fyId}`, id, fyId, batchId, debit, credit);

  const fsliRow = db.prepare("SELECT id FROM FSLI WHERE fsli_code = ? LIMIT 1").get(fsliCode) as { id: string } | undefined;
  const fsliId = fsliRow?.id || fsliCode;

  db.prepare(`
    INSERT OR IGNORE INTO LedgerMapping (id, ledger_id, financial_year_id, mapped_fsli_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'Approved', ?, ?)
  `).run(`map-${id}-${fyId}`, id, fyId, fsliId, now, now);
}

export function runTradingClosingStockRoutingTests(): {
  allPassed: boolean;
  totalTests: number;
  passedTests: number;
  results: TestResult[];
} {
  console.log('\n========================================================================');
  console.log('   STARTING AUTOMATED VERIFICATION: CLOSING STOCK ROUTING SUITE');
  console.log('========================================================================\n');

  const results: TestResult[] = [];

  function record(scenario: string, passed: boolean, message: string, details?: Record<string, unknown>) {
    results.push({ scenario, passed, message, details });
    const mark = passed ? '✅ PASS' : '❌ FAIL';
    console.log(`${mark} [${scenario}] ${message}`);
    if (details) {
      console.log('   Details:', JSON.stringify(details));
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 1: Manufacturing Unit with Raw Materials Closing Stock
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES ('unit-mfg-rm', 'default-entity', 'Mfg RM Plant', datetime('now'))
    `).run();
    setUnitType(db, 'unit-mfg-rm', 'MANUFACTURING');

    // Create Raw Materials closing stock adjustment ₹50,000
    const adj = createClosingStockAdjustment(db, {
      unitId: 'unit-mfg-rm',
      financialYearId: 'fy-2025-26',
      closingStockValue: 50000,
      stockCategory: 'RAW_MATERIALS',
      adjustmentDate: '2026-03-31',
      narration: 'Year-end RM stock valuation',
      createdBy: 'Materials Manager',
    });

    submitAdjustmentForReview(db, adj.id, 'Materials Manager');
    approveAdjustment(db, adj.id, 'Plant Head');
    applyAdjustment(db, adj.id, 'Accounts');

    const report = generateReportingHierarchyData(db, 'fy-2025-26', { unitId: 'unit-mfg-rm' });
    const sch25 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    const passed = (sch25?.cyTotal === 50000) &&
                   (!sch29 || sch29.cyTotal === 0) &&
                   (sch17?.cyTotal === 50000) &&
                   (report.balanceSheetDifference === 0);

    record(
      'Scenario 1: Manufacturing Raw Materials Closing Stock',
      passed,
      'Raw Materials closing stock correctly routed to Note 25 and Note 17 (Inventories); Note 29 remains 0',
      {
        sch25Total: sch25?.cyTotal,
        sch29Total: sch29?.cyTotal,
        sch17Total: sch17?.cyTotal,
        bsDiff: report.balanceSheetDifference,
      }
    );
  } catch (err) {
    record('Scenario 1: Manufacturing Raw Materials Closing Stock', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 2: Manufacturing Unit with Finished Goods Closing Stock
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES ('unit-mfg-fg', 'default-entity', 'Mfg FG Plant', datetime('now'))
    `).run();
    setUnitType(db, 'unit-mfg-fg', 'MANUFACTURING');

    // Create Finished Goods closing stock adjustment ₹80,000
    const adj = createClosingStockAdjustment(db, {
      unitId: 'unit-mfg-fg',
      financialYearId: 'fy-2025-26',
      closingStockValue: 80000,
      stockCategory: 'FINISHED_GOODS',
      adjustmentDate: '2026-03-31',
      narration: 'Year-end FG stock valuation',
      createdBy: 'Warehouse Supervisor',
    });

    submitAdjustmentForReview(db, adj.id, 'Warehouse Supervisor');
    approveAdjustment(db, adj.id, 'Plant Head');
    applyAdjustment(db, adj.id, 'Accounts');

    const report = generateReportingHierarchyData(db, 'fy-2025-26', { unitId: 'unit-mfg-fg' });
    const sch25 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    const passed = (sch25?.cyTotal === 80000) &&
                   (!sch29 || sch29.cyTotal === 0) &&
                   (sch17?.cyTotal === 80000) &&
                   (report.calculatedSchedules.stockMovement.totalClosingStock === 80000);

    record(
      'Scenario 2: Manufacturing Finished Goods Closing Stock',
      passed,
      'Finished Goods closing stock correctly routed to Note 25 Finished Goods and Note 17; Note 29 remains 0',
      {
        sch25Total: sch25?.cyTotal,
        sch29Total: sch29?.cyTotal,
        totalClosingStock: report.calculatedSchedules.stockMovement.totalClosingStock,
      }
    );
  } catch (err) {
    record('Scenario 2: Manufacturing Finished Goods Closing Stock', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 3: Manufacturing Unit with Work-in-Progress (WIP) Closing Stock
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES ('unit-mfg-wip', 'default-entity', 'Mfg WIP Plant', datetime('now'))
    `).run();
    setUnitType(db, 'unit-mfg-wip', 'MANUFACTURING');

    // Create WIP closing stock adjustment ₹35,000
    const adj = createClosingStockAdjustment(db, {
      unitId: 'unit-mfg-wip',
      financialYearId: 'fy-2025-26',
      closingStockValue: 35000,
      stockCategory: 'WORK_IN_PROGRESS',
      adjustmentDate: '2026-03-31',
      narration: 'Year-end WIP valuation',
      createdBy: 'Production Manager',
    });

    submitAdjustmentForReview(db, adj.id, 'Production Manager');
    approveAdjustment(db, adj.id, 'Plant Head');
    applyAdjustment(db, adj.id, 'Accounts');

    const report = generateReportingHierarchyData(db, 'fy-2025-26', { unitId: 'unit-mfg-wip' });
    const sch25 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    const passed = (sch25?.cyTotal === 35000) &&
                   (!sch29 || sch29.cyTotal === 0) &&
                   (sch17?.cyTotal === 35000) &&
                   (report.calculatedSchedules.stockMovement.totalClosingStock === 35000);

    record(
      'Scenario 3: Manufacturing WIP Closing Stock',
      passed,
      'WIP closing stock correctly routed to Note 25 WIP and Note 17; Note 29 remains 0',
      {
        sch25Total: sch25?.cyTotal,
        sch29Total: sch29?.cyTotal,
        totalClosingStock: report.calculatedSchedules.stockMovement.totalClosingStock,
      }
    );
  } catch (err) {
    record('Scenario 3: Manufacturing WIP Closing Stock', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 4: Trading Unit with Closing Stock of Trading Goods
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES ('unit-trd-retail', 'default-entity', 'ABC Trading Division', datetime('now'))
    `).run();
    setUnitType(db, 'unit-trd-retail', 'TRADING');

    // Verify unit classification discovery
    const detectedType = getUnitType(db, 'unit-trd-retail');
    if (detectedType !== 'TRADING') throw new Error(`Expected TRADING unit type, got ${detectedType}`);

    // Create Trading Goods closing stock adjustment ₹120,000 (auto-detects TRADING_GOODS from unitType)
    const adj = createClosingStockAdjustment(db, {
      unitId: 'unit-trd-retail',
      financialYearId: 'fy-2025-26',
      closingStockValue: 120000,
      adjustmentDate: '2026-03-31',
      narration: 'Trading goods inventory valuation',
      createdBy: 'Store Manager',
    });

    // Check lines: Dr CA_INVENT_TRD, Cr EXP_TRD_CL_STOCK
    const drLine = adj.lines.find(l => l.debit > 0);
    const crLine = adj.lines.find(l => l.credit > 0);
    if (drLine?.fsliCode !== 'CA_INVENT_TRD') throw new Error(`Expected Dr CA_INVENT_TRD, got ${drLine?.fsliCode}`);
    if (crLine?.fsliCode !== 'EXP_TRD_CL_STOCK') throw new Error(`Expected Cr EXP_TRD_CL_STOCK, got ${crLine?.fsliCode}`);

    submitAdjustmentForReview(db, adj.id, 'Store Manager');
    approveAdjustment(db, adj.id, 'Finance Lead');
    applyAdjustment(db, adj.id, 'Accountant');

    const report = generateReportingHierarchyData(db, 'fy-2025-26', { unitId: 'unit-trd-retail' });
    const sch25 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    // Note 29: COGS credit reduction = -120000 (Opening 0 + Purchases 0 - Closing 120000)
    // Note 25: MUST BE 0 (strictly NO trading stock in Note 25)
    // Note 17: Inventories asset = 120000
    const passed = (sch29?.cyTotal === -120000) &&
                   (!sch25 || sch25.cyTotal === 0) &&
                   (report.calculatedSchedules.stockMovement.totalClosingStock === 0) &&
                   (report.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 120000) &&
                   (sch17?.cyTotal === 120000) &&
                   (report.balanceSheetDifference === 0);

    record(
      'Scenario 4: Trading Unit Closing Stock',
      passed,
      'Trading Goods closing stock routes strictly to Note 29 (Cost of Trading Items Sold) and Note 17; strictly NOT to Note 25',
      {
        sch29Total: sch29?.cyTotal,
        sch25Total: sch25?.cyTotal,
        tradingCOGSClosing: report.calculatedSchedules.tradingCOGS.lessClosingStockTrading,
        mfgStockMovementClosing: report.calculatedSchedules.stockMovement.totalClosingStock,
        sch17Total: sch17?.cyTotal,
        bsDiff: report.balanceSheetDifference,
      }
    );
  } catch (err) {
    record('Scenario 4: Trading Unit Closing Stock', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 5: Trading Unit with Opening Stock, Purchases, and Closing Stock
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES ('unit-trd-full', 'default-entity', 'Global Traders Unit', datetime('now'))
    `).run();
    setUnitType(db, 'unit-trd-full', 'TRADING');

    // 1. Opening Stock for Trading: ₹70,000 -> mapped to EXP_TRD_OP_STOCK (Note 29)
    addTestLedger(db, 'led-trd-op', 'unit-trd-full', 'Opening Stock - Trading', 'EXP_TRD_OP_STOCK', 70000, 0);

    // 2. Purchases of Trading Goods: ₹200,000 -> mapped to EXP_PUR_STOCK (Note 29)
    addTestLedger(db, 'led-trd-pur', 'unit-trd-full', 'Purchases - Trade Items', 'EXP_PUR_STOCK', 200000, 0);

    // 3. Trade Creditors to balance TB: ₹270,000 Credit
    addTestLedger(db, 'led-trd-cred', 'unit-trd-full', 'Trade Creditors', 'CL_TRADE_PAY', 0, 270000);

    // 4. Create Closing Stock adjustment: ₹90,000
    const adj = createClosingStockAdjustment(db, {
      unitId: 'unit-trd-full',
      financialYearId: 'fy-2025-26',
      closingStockValue: 90000,
      stockCategory: 'TRADING_GOODS',
      adjustmentDate: '2026-03-31',
      narration: 'Closing Stock for Trading items',
      createdBy: 'Store Manager',
    });

    submitAdjustmentForReview(db, adj.id, 'Store Manager');
    approveAdjustment(db, adj.id, 'Finance Lead');
    applyAdjustment(db, adj.id, 'Accountant');

    const report = generateReportingHierarchyData(db, 'fy-2025-26', { unitId: 'unit-trd-full' });
    const sch25 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17 = report.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    const cogs = report.calculatedSchedules.tradingCOGS;
    // Formula: COGS = Opening (70,000) + Purchases (200,000) - Closing (90,000) = 180,000
    const expectedCOGS = 70000 + 200000 - 90000; // 180000

    const passed = (cogs.openingStockTrading === 70000) &&
                   (cogs.addPurchases === 200000) &&
                   (cogs.lessClosingStockTrading === 90000) &&
                   (cogs.costOfTradingItemsSold === expectedCOGS) &&
                   (sch29?.cyTotal === expectedCOGS) &&
                   (!sch25 || sch25.cyTotal === 0) &&
                   (sch17?.cyTotal === 90000) &&
                   (report.balanceSheetDifference === 0);

    record(
      'Scenario 5: Trading Unit Complete COGS Cycle',
      passed,
      'Note 29 COGS calculated accurately (Opening + Purchases - Closing = 180,000) with zero leakage into Note 25',
      {
        openingStock: cogs.openingStockTrading,
        purchases: cogs.addPurchases,
        closingStock: cogs.lessClosingStockTrading,
        costOfGoodsSold: cogs.costOfTradingItemsSold,
        sch29Total: sch29?.cyTotal,
        sch25Total: sch25?.cyTotal,
        sch17Total: sch17?.cyTotal,
        bsDiff: report.balanceSheetDifference,
      }
    );
  } catch (err) {
    record('Scenario 5: Trading Unit Complete COGS Cycle', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 6: Mixed Consolidated Reporting (Manufacturing + Trading Units)
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    // 1. Manufacturing Unit
    const mfgUnitId = 'unit-mfg-mixed';
    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES (?, 'default-entity', 'Delta Manufacturing Unit', datetime('now'))
    `).run(mfgUnitId);
    setUnitType(db, mfgUnitId, 'MANUFACTURING');

    // MFG Opening Stock in TB: ₹40,000 (Finished Goods)
    addTestLedger(db, 'led-mfg-op', mfgUnitId, 'Opening Stock - FG', 'EXP_CHG_INV_OP_MFG', 40000, 0);

    // MFG Creditors to balance opening stock: ₹40,000
    addTestLedger(db, 'led-mfg-cred', mfgUnitId, 'Creditors Mfg', 'CL_TRADE_PAY', 0, 40000);

    // MFG Closing Stock Adjustment: Finished Goods ₹100,000
    const adjMfg = createClosingStockAdjustment(db, {
      unitId: mfgUnitId,
      financialYearId: 'fy-2025-26',
      closingStockValue: 100000,
      stockCategory: 'FINISHED_GOODS',
      adjustmentDate: '2026-03-31',
      narration: 'MFG FG Closing Stock',
      createdBy: 'Mfg Accountant',
    });
    submitAdjustmentForReview(db, adjMfg.id, 'Mfg Accountant');
    approveAdjustment(db, adjMfg.id, 'Plant Head');
    applyAdjustment(db, adjMfg.id, 'Finance Lead');

    // 2. Trading Unit
    const trdUnitId = 'unit-trd-mixed';
    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES (?, 'default-entity', 'Delta Trading Unit', datetime('now'))
    `).run(trdUnitId);
    setUnitType(db, trdUnitId, 'TRADING');

    // Trading Opening Stock: ₹60,000
    addTestLedger(db, 'led-trd-op-mixed', trdUnitId, 'Opening Stock - Trading', 'EXP_TRD_OP_STOCK', 60000, 0);

    // Trading Purchases: ₹150,000
    addTestLedger(db, 'led-trd-pur-mixed', trdUnitId, 'Purchases - Trading', 'EXP_PUR_STOCK', 150000, 0);

    // Trading Creditors: ₹210,000 Credit
    addTestLedger(db, 'led-trd-cred-mixed', trdUnitId, 'Creditors Trading', 'CL_TRADE_PAY', 0, 210000);

    // Trading Closing Stock Adjustment: ₹85,000
    const adjTrd = createClosingStockAdjustment(db, {
      unitId: trdUnitId,
      financialYearId: 'fy-2025-26',
      closingStockValue: 85000,
      stockCategory: 'TRADING_GOODS',
      adjustmentDate: '2026-03-31',
      narration: 'Trading Goods Closing Stock',
      createdBy: 'Store Manager',
    });
    submitAdjustmentForReview(db, adjTrd.id, 'Store Manager');
    approveAdjustment(db, adjTrd.id, 'Finance Lead');
    applyAdjustment(db, adjTrd.id, 'Accountant');

    // Test Backward Compatibility Helper: realignTradingClosingStockAdjustments
    const realignedCount = realignTradingClosingStockAdjustments(db);
    console.log('    Migration Helper realignTradingClosingStockAdjustments run count:', realignedCount);

    // 3. Consolidated Statement Package (Phase 12)
    const fsConsolidated = generateFinancialStatements(db, 'fy-2025-26');
    const repConsolidated = generateReportingHierarchyData(db, 'fy-2025-26');

    const sch25Cons = repConsolidated.scheduleRows.find(s => s.scheduleCode === 'SCH_25');
    const sch29Cons = repConsolidated.scheduleRows.find(s => s.scheduleCode === 'SCH_29');
    const sch17Cons = repConsolidated.scheduleRows.find(s => s.scheduleCode === 'SCH_17');

    // Note 25: Closing MFG (100,000) - Opening MFG (40,000) = 60,000 net increase
    const expectedMfgMovement = 100000 - 40000; // 60,000

    // Note 29: Opening (60,000) + Purchases (150,000) - Closing (85,000) = 125,000
    const expectedTradingCOGS = 60000 + 150000 - 85000; // 125,000

    // Note 17 (Inventories): Total asset = FG (100,000) + Trade (85,000) = 185,000
    const expectedTotalInventories = 100000 + 85000; // 185,000

    const isSch25Correct = sch25Cons?.cyTotal === expectedMfgMovement;
    const isSch29Correct = sch29Cons?.cyTotal === expectedTradingCOGS;
    const isSch17Correct = sch17Cons?.cyTotal === expectedTotalInventories;
    const isBalanced = repConsolidated.balanceSheetDifference === 0;

    // 4. Run Phase 13 Final Validation Engine
    const valResult = runFinalValidation(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });
    const isPhase13Passing = valResult.overallStatus !== 'ERROR' && valResult.overallStatus !== 'BLOCKED';

    // 5. Run Phase 15 Unit & Consolidated Reporting
    const p15Data = compileUnitConsolidatedReportingData(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });
    const isPhase15Passing = p15Data.activeContextSummary.isBalancedCY &&
                            p15Data.activeContextSummary.differenceCY === 0 &&
                            p15Data.unitRows.length >= 2;

    const allPassed6 = isSch25Correct && isSch29Correct && isSch17Correct && isBalanced && isPhase13Passing && isPhase15Passing;

    record(
      'Scenario 6: Mixed Consolidated Reporting',
      allPassed6,
      'Consolidated reporting completely separates Mfg (Note 25: ₹60,000) and Trading (Note 29: ₹125,000) with zero duplication, perfect BS balance, Phase 13 pass, and Phase 15 reconciliation',
      {
        sch25Total: sch25Cons?.cyTotal,
        expectedSch25: expectedMfgMovement,
        sch29Total: sch29Cons?.cyTotal,
        expectedSch29: expectedTradingCOGS,
        sch17Total: sch17Cons?.cyTotal,
        expectedTotalInventories,
        sch17TotalCons: sch17Cons?.cyTotal,
        expectedSch17: expectedTotalInventories,
        bsDifference: repConsolidated.balanceSheetDifference,
        phase13Status: valResult.overallStatus,
        phase15BsDifference: p15Data.activeContextSummary.differenceCY,
      }
    );
  } catch (err) {
    record('Scenario 6: Mixed Consolidated Reporting', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 7: Legacy UI-Style CA_INVENT Debit + TB Opening Stock in Trading Unit (Zero Duplicate in Note 25)
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    const trdId = 'unit-trd-legacy-ui';
    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES (?, 'default-entity', 'Andarkottaram Trading Store', datetime('now'))
    `).run(trdId);
    setUnitType(db, trdId, 'TRADING');

    // Simulate Tally Opening Stock classified under EXP_CHG_INV_OP_MFG + Purchases under EXP_PUR_STOCK
    addTestLedger(db, 'led-trd7-op', trdId, 'Opening Stock', 'EXP_CHG_INV_OP_MFG', 70000, 0);
    addTestLedger(db, 'led-trd7-pur', trdId, 'Purchases', 'EXP_PUR_STOCK', 200000, 0);
    addTestLedger(db, 'led-trd7-cred', trdId, 'Trade Creditors', 'CL_TRADE_PAY', 0, 270000);

    // Simulate existing adjustment where UI previously defaulted Debit to CA_INVENT and Credit to EXP_TRD_CL_STOCK
    const caInventRow = db.prepare("SELECT id FROM FSLI WHERE fsli_code = 'CA_INVENT' LIMIT 1").get() as { id: string };
    const trdClRow = db.prepare("SELECT id FROM FSLI WHERE fsli_code = 'EXP_TRD_CL_STOCK' LIMIT 1").get() as { id: string };

    const adj = createAdjustment(db, {
      unitId: trdId,
      financialYearId: 'fy-2025-26',
      adjustmentDate: '2026-03-31',
      adjustmentType: 'Closing Stock',
      stockCategory: 'TRADING_GOODS',
      isClosingStock: true,
      closingStockValue: 90000,
      narration: 'Existing closing stock as at 31/03/2026',
      lines: [
        { ledgerName: 'Closing Stock (Inventories)', fsliId: caInventRow.id, debit: 90000, credit: 0 },
        { ledgerName: 'Closing Stock (Trading Goods — Cost of Sales)', fsliId: trdClRow.id, debit: 0, credit: 90000 },
      ],
    });
    submitAdjustmentForReview(db, adj.id, 'User');
    approveAdjustment(db, adj.id, 'Manager');
    applyAdjustment(db, adj.id, 'Accountant');

    // Do NOT delete or rewrite the adjustment — test reporting calculation directly
    const rep = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdId });
    const notes = generateNotesData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdId });
    const val = runFinalValidation(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdId });

    const note17 = notes.notes.find(n => n.noteNumber === 17);
    const note25 = notes.notes.find(n => n.noteNumber === 25);
    const note29 = notes.notes.find(n => n.noteNumber === 29);
    const n17Trade = note17?.lines.find(l => l.lineId === 'n17-trade')?.cyAmount;
    const doubleCountRes = val.results.find(r => r.validation_id === VALIDATION_IDS.STOCK_MOVEMENT_DOUBLE_COUNT);

    const passed =
      note17?.cyTotal === 90000 &&
      n17Trade === 90000 &&
      note29?.cyTotal === 180000 &&
      note25?.cyTotal === 0 &&
      rep.calculatedSchedules.stockMovement.totalClosingStock === 0 &&
      rep.calculatedSchedules.stockMovement.totalOpeningStock === 0 &&
      rep.balanceSheetDifference === 0 &&
      doubleCountRes?.status === 'PASS';

    record(
      'Scenario 7: Legacy UI-Style CA_INVENT + TB Opening Stock Isolation',
      passed,
      'Note 17 Trading = ₹90,000, Note 29 COGS = ₹1,80,000, Note 25 = ₹0 without modifying existing adjustment records',
      {
        note17Total: note17?.cyTotal,
        n17Trade,
        note25Total: note25?.cyTotal,
        note29Total: note29?.cyTotal,
        bsDiff: rep.balanceSheetDifference,
        doubleCountValidation: doubleCountRes?.status,
      }
    );
  } catch (err) {
    record('Scenario 7: Legacy UI-Style CA_INVENT + TB Opening Stock Isolation', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 8: Trading Unit with Zero Opening Stock & Reversal Verification
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();

    const trdZeroId = 'unit-trd-zero-op';
    db.prepare(`
      INSERT INTO Unit (id, entity_id, unit_name, created_at)
      VALUES (?, 'default-entity', 'Zero Opening Trading Unit', datetime('now'))
    `).run(trdZeroId);
    setUnitType(db, trdZeroId, 'TRADING');

    addTestLedger(db, 'led-z-cred', trdZeroId, 'Trade Creditors', 'CL_TRADE_PAY', 0, 100000);
    addTestLedger(db, 'led-z-bank', trdZeroId, 'Bank Account', 'CA_BANK_BAL', 100000, 0);

    const adj = createClosingStockAdjustment(db, {
      unitId: trdZeroId,
      financialYearId: 'fy-2025-26',
      closingStockValue: 50000,
      stockCategory: 'TRADING_GOODS',
      adjustmentDate: '2026-03-31',
      narration: 'Closing Stock ₹50,000 with zero opening stock',
    });
    submitAdjustmentForReview(db, adj.id, 'User');
    approveAdjustment(db, adj.id, 'Manager');
    applyAdjustment(db, adj.id, 'Accountant');

    const notes = generateNotesData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdZeroId });
    const note17 = notes.notes.find(n => n.noteNumber === 17);
    const note25 = notes.notes.find(n => n.noteNumber === 25);
    const note29 = notes.notes.find(n => n.noteNumber === 29);

    const beforeRevOk =
      note17?.cyTotal === 50000 &&
      note29?.lines.find(l => l.lineId === 'n29-op-trd')?.cyAmount === 0 &&
      note29?.lines.find(l => l.lineId === 'n29-cl-trd')?.cyAmount === 50000 &&
      note29?.cyTotal === -50000 &&
      note25?.cyTotal === 0;

    // Now reverse the adjustment and verify Note 29 lessClosingStock returns to 0
    reverseAdjustment(db, adj.id, 'Verify reversal clears closing stock', 'Accountant');
    const repAfterRev = generateReportingHierarchyData(db, 'fy-2025-26', { scope: 'UNIT', unitId: trdZeroId });
    const afterRevOk =
      repAfterRev.calculatedSchedules.tradingCOGS.lessClosingStockTrading === 0 &&
      repAfterRev.calculatedSchedules.stockMovement.netIncreaseDecreaseTotal === 0;

    record(
      'Scenario 8: Trading Unit Zero Opening Stock & Reversal',
      beforeRevOk && afterRevOk,
      'Zero opening stock deducted ₹50,000 closing stock once in Note 29, zero in Note 25, and cleanly zeroed on reversal',
      {
        note17Total: note17?.cyTotal,
        note29COGS: note29?.cyTotal,
        note25Total: note25?.cyTotal,
        closingAfterReversal: repAfterRev.calculatedSchedules.tradingCOGS.lessClosingStockTrading,
      }
    );
  } catch (err) {
    record('Scenario 8: Trading Unit Zero Opening Stock & Reversal', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // SCENARIO 9: Prompt Consolidated Exact Numbers (Mfg Op 40k/Cl 100k + Trading Op 70k/Pur 200k/Cl 90k)
  // ───────────────────────────────────────────────────────────────────────────
  try {
    const db = createTestDatabase();
    const baselineFs = generateFinancialStatements(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });
    const baselineSurplus = baselineFs.incomeExpenditure.netSurplusCY;

    // Unit 1: Manufacturing
    const mfgId = 'unit-mfg-s9';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Manufacturing Plant 1', datetime('now'))`).run(mfgId);
    setUnitType(db, mfgId, 'MANUFACTURING');
    addTestLedger(db, 'l-s9-mfg-op', mfgId, 'Opening FG', 'EXP_CHG_INV_OP_MFG', 40000, 0);
    addTestLedger(db, 'l-s9-mfg-cap', mfgId, 'Capital', 'EQ_CAP_FUND', 0, 40000);

    const adjMfg = createClosingStockAdjustment(db, {
      unitId: mfgId,
      financialYearId: 'fy-2025-26',
      closingStockValue: 100000,
      stockCategory: 'FINISHED_GOODS',
      adjustmentDate: '2026-03-31',
    });
    submitAdjustmentForReview(db, adjMfg.id, 'User');
    approveAdjustment(db, adjMfg.id, 'Manager');
    applyAdjustment(db, adjMfg.id, 'Accountant');

    // Unit 2: Trading (including mixed UI-style CA_INVENT debit edge case -> still must not hit Note 25)
    const trdId = 'unit-trd-s9';
    db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES (?, 'default-entity', 'Trading Division 1', datetime('now'))`).run(trdId);
    setUnitType(db, trdId, 'TRADING');
    addTestLedger(db, 'l-s9-trd-op', trdId, 'Opening Stock', 'EXP_TRD_OP_STOCK', 70000, 0);
    addTestLedger(db, 'l-s9-trd-pur', trdId, 'Purchases', 'EXP_PUR_STOCK', 200000, 0);
    addTestLedger(db, 'l-s9-trd-crd', trdId, 'Creditors', 'CL_TRADE_PAY', 0, 270000);

    const adjTrd = createClosingStockAdjustment(db, {
      unitId: trdId,
      financialYearId: 'fy-2025-26',
      closingStockValue: 90000,
      stockCategory: 'TRADING_GOODS',
      adjustmentDate: '2026-03-31',
    });
    submitAdjustmentForReview(db, adjTrd.id, 'User');
    approveAdjustment(db, adjTrd.id, 'Manager');
    applyAdjustment(db, adjTrd.id, 'Accountant');

    const fs = generateFinancialStatements(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });
    const notes = generateNotesData(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });
    const val = runFinalValidation(db, 'fy-2025-26', { scope: 'CONSOLIDATED' });

    const note17 = notes.notes.find(n => n.noteNumber === 17);
    const note25 = notes.notes.find(n => n.noteNumber === 25);
    const note29 = notes.notes.find(n => n.noteNumber === 29);

    const ieNote25Line = fs.incomeExpenditure.lines.find(l => l.statementLineId === 'ie-inc-25');
    const ieNote29Line = fs.incomeExpenditure.lines.find(l => l.statementLineId === 'ie-exp-29');
    const dcCheck = val.results.find(r => r.validation_id === VALIDATION_IDS.STOCK_MOVEMENT_DOUBLE_COUNT);

    const expectedNetSurplus = baselineSurplus + 60000 - 180000;
    const passed =
      note17?.cyTotal === 190000 &&
      note17?.lines.find(l => l.lineId === 'n17-fg')?.cyAmount === 100000 &&
      note17?.lines.find(l => l.lineId === 'n17-trade')?.cyAmount === 90000 &&
      note25?.cyTotal === 60000 &&
      note29?.cyTotal === 180000 &&
      ieNote25Line?.cyAmount === 60000 &&
      ieNote29Line?.cyAmount === 180000 &&
      fs.incomeExpenditure.netSurplusCY === expectedNetSurplus &&
      fs.balanceSheet.differenceCY === 0 &&
      dcCheck?.status === 'PASS';

    record(
      'Scenario 9: Exact Consolidated P&L Verification (Mfg + Trading)',
      passed,
      'Note 17 = ₹1,90,000 (FG 1L + Trade 90k), Note 25 = ₹60,000, Note 29 = ₹1,80,000, Net Surplus delta = -₹1,20,000, Zero Duplicate Credit',
      {
        note17Total: note17?.cyTotal,
        note25Total: note25?.cyTotal,
        note29Total: note29?.cyTotal,
        baselineSurplus,
        expectedNetSurplus,
        netSurplus: fs.incomeExpenditure.netSurplusCY,
        bsDiff: fs.balanceSheet.differenceCY,
        doubleCountStatus: dcCheck?.status,
      }
    );
  } catch (err) {
    record('Scenario 9: Exact Consolidated P&L Verification (Mfg + Trading)', false, `Error: ${err instanceof Error ? err.message : String(err)}`);
  }

  const passedTests = results.filter(r => r.passed).length;
  const totalTests = results.length;
  const allPassed = passedTests === totalTests;

  console.log('\n========================================================================');
  console.log(`   AUTOMATED TEST RUN COMPLETE: ${passedTests}/${totalTests} SCENARIOS PASSED`);
  console.log(`   OVERALL STATUS: ${allPassed ? 'SUCCESS - ALL TESTS PASSED' : 'FAILURE'}`);
  console.log('========================================================================\n');

  return {
    allPassed,
    totalTests,
    passedTests,
    results,
  };
}

// Direct execution when run as standalone script
if (require.main === module || process.argv.includes('--run')) {
  const result = runTradingClosingStockRoutingTests();
  process.exit(result.allPassed ? 0 : 1);
}
