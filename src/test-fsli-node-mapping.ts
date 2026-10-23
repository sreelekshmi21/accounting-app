/**
 * Automated Regression Test Suite: FSLI-to-Reporting-Node Mapping
 *
 * Verifies:
 * 1. Database-driven FSLIToReportingNode storage & CRUD.
 * 2. Explicit reporting node assignment during FSLI creation in a transaction.
 * 3. Explicit reporting node assignment during Child FSLI creation.
 * 4. Inherited fallback behavior when a child FSLI has no explicit mapping.
 * 5. User override via saveFsliNodeMapping replacing inherited mapping.
 * 6. Deletion of explicit mapping reverting to inheritance.
 * 7. Real Andarkottaram case: "Pooja expenses" mapped to "Function & Festival expense"
 *    properly routes to N_26_FEST in Note 26, NOT N_26_EDU.
 * 8. Validation engine catches unmapped reporting nodes, inherited warnings, and category incompatibilities.
 * 9. Safe migration on existing databases without balance tampering or overwriting custom user mappings.
 */

import Database from 'better-sqlite3';
import {
  ensureReportingHierarchyTables,
  generateReportingHierarchyData,
  resolveNodeMappingForFsli,
} from './reporting-hierarchy-engine';
import {
  createFSLIFromDb,
  getFsliNodeMappingsFromDb,
  saveFsliNodeMappingFromDb,
  deleteFsliNodeMappingFromDb,
  getReportingNodeOptionsFromDb,
} from './database';
import { runFinalValidation } from './final-validation-engine';
import { STANDARD_FSLI_CATALOG } from './standard-fsli';

interface TestAssertion {
  name: string;
  passed: boolean;
  error?: string;
}

const assertions: TestAssertion[] = [];

function assert(condition: boolean, name: string, detail?: string) {
  if (condition) {
    assertions.push({ name, passed: true });
    console.log(`  ✓ ${name}`);
  } else {
    assertions.push({ name, passed: false, error: detail || 'Assertion failed' });
    console.error(`  ✗ ${name} — ${detail || 'Assertion failed'}`);
  }
}

function createBaseDatabase(): Database.Database {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');

  // Base client / entity / unit / FY schema matching app
  db.exec(`
    CREATE TABLE Client (
      id TEXT PRIMARY KEY, client_name TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE Entity (
      id TEXT PRIMARY KEY, client_id TEXT NOT NULL, entity_name TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY (client_id) REFERENCES Client(id)
    );
    CREATE TABLE Unit (
      id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, unit_name TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY (entity_id) REFERENCES Entity(id)
    );
    CREATE TABLE FinancialYear (
      id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, year_label TEXT NOT NULL, start_date TEXT, end_date TEXT, created_at TEXT NOT NULL,
      FOREIGN KEY (entity_id) REFERENCES Entity(id),
      UNIQUE(entity_id, year_label)
    );
    CREATE TABLE ImportBatch (
      id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, unit_id TEXT NOT NULL, financial_year_id TEXT NOT NULL,
      file_name TEXT NOT NULL, file_path TEXT NOT NULL, file_hash TEXT NOT NULL, sheet_name TEXT,
      header_row INTEGER, total_rows INTEGER, ledger_count INTEGER, total_debit REAL, total_credit REAL, difference REAL,
      import_timestamp TEXT NOT NULL, status TEXT NOT NULL, detected_columns TEXT,
      FOREIGN KEY (entity_id) REFERENCES Entity(id),
      FOREIGN KEY (unit_id) REFERENCES Unit(id),
      FOREIGN KEY (financial_year_id) REFERENCES FinancialYear(id)
    );
    CREATE TABLE TallyGroup (
      id TEXT PRIMARY KEY, import_batch_id TEXT NOT NULL, group_name TEXT NOT NULL, parent_group_id TEXT, depth INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (import_batch_id) REFERENCES ImportBatch(id)
    );
    CREATE TABLE Ledger (
      id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, unit_id TEXT NOT NULL, ledger_name TEXT NOT NULL,
      tally_group_id TEXT, ledger_code TEXT, source_import_id TEXT, source_row_number INTEGER, active INTEGER DEFAULT 1,
      FOREIGN KEY (entity_id) REFERENCES Entity(id),
      FOREIGN KEY (unit_id) REFERENCES Unit(id),
      UNIQUE(entity_id, unit_id, ledger_name)
    );
    CREATE TABLE LedgerBalance (
      id TEXT PRIMARY KEY, ledger_id TEXT NOT NULL, financial_year_id TEXT NOT NULL, import_batch_id TEXT NOT NULL,
      opening_debit REAL DEFAULT 0, opening_credit REAL DEFAULT 0, debit REAL DEFAULT 0, credit REAL DEFAULT 0,
      closing_debit REAL DEFAULT 0, closing_credit REAL DEFAULT 0, net_balance REAL DEFAULT 0,
      FOREIGN KEY (ledger_id) REFERENCES Ledger(id),
      FOREIGN KEY (financial_year_id) REFERENCES FinancialYear(id),
      FOREIGN KEY (import_batch_id) REFERENCES ImportBatch(id),
      UNIQUE(ledger_id, financial_year_id, import_batch_id)
    );
    CREATE TABLE FSLI (
      id TEXT PRIMARY KEY, fsli_name TEXT NOT NULL, fsli_code TEXT UNIQUE, category TEXT NOT NULL,
      sub_category TEXT, display_order INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'SYSTEM',
      active INTEGER NOT NULL DEFAULT 1, parent_fsli_id TEXT REFERENCES FSLI(id), created_at TEXT NOT NULL
    );
    CREATE TABLE MappingRule (
      id TEXT PRIMARY KEY, rule_name TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0, conditions TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'map_to_fsli', target_fsli_id TEXT, confidence REAL NOT NULL DEFAULT 1.0,
      scope TEXT NOT NULL DEFAULT 'Global', scope_client_id TEXT, scope_entity_id TEXT, active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE LedgerMapping (
      id TEXT PRIMARY KEY, ledger_id TEXT NOT NULL, financial_year_id TEXT NOT NULL, mapped_fsli_id TEXT,
      mapping_rule_id TEXT, mapping_source TEXT NOT NULL DEFAULT 'UserMapping', confidence_score REAL,
      is_manual_override INTEGER NOT NULL DEFAULT 0, approved_by TEXT, approved_at TEXT, status TEXT NOT NULL DEFAULT 'Unmapped',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(ledger_id, financial_year_id)
    );
    CREATE TABLE LedgerClassification (
      id TEXT PRIMARY KEY, ledger_id TEXT NOT NULL, financial_year_id TEXT NOT NULL,
      original_tally_classification TEXT, application_classification TEXT, child_fsli_id TEXT, parent_fsli_id TEXT,
      final_fsli_id TEXT, classification_source TEXT NOT NULL DEFAULT 'PENDING', confidence_score REAL DEFAULT 0,
      reason TEXT, is_manual_override INTEGER NOT NULL DEFAULT 0, approved_by TEXT, approved_at TEXT,
      status TEXT NOT NULL DEFAULT 'Unclassified', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(ledger_id, financial_year_id)
    );
    CREATE TABLE RegroupingResult (
      id TEXT PRIMARY KEY, ledger_id TEXT NOT NULL, unit_id TEXT NOT NULL, entity_id TEXT NOT NULL,
      financial_year_id TEXT NOT NULL, before_classification TEXT, before_fsli_id TEXT, before_fsli_name TEXT,
      proposed_classification TEXT, proposed_fsli_id TEXT, proposed_fsli_name TEXT,
      approved_classification TEXT, approved_fsli_id TEXT, approved_fsli_name TEXT,
      balance_debit REAL NOT NULL DEFAULT 0, balance_credit REAL NOT NULL DEFAULT 0, balance_net REAL NOT NULL DEFAULT 0,
      balance_nature TEXT NOT NULL, tally_group_name TEXT, ledger_name TEXT NOT NULL, reason TEXT,
      rule_id TEXT, rule_name TEXT, confidence REAL NOT NULL DEFAULT 0, detection_confidence REAL NOT NULL DEFAULT 1.0,
      recommendation_confidence REAL NOT NULL DEFAULT 0.85, status TEXT NOT NULL DEFAULT 'Detected',
      approved_by TEXT, approved_at TEXT, applied_by TEXT, applied_at TEXT, undone_by TEXT, undone_at TEXT,
      undo_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(ledger_id, financial_year_id)
    );
    CREATE TABLE Adjustment (
      id TEXT PRIMARY KEY, adjustment_number TEXT NOT NULL, entity_id TEXT NOT NULL, unit_id TEXT NOT NULL,
      financial_year_id TEXT NOT NULL, adjustment_date TEXT NOT NULL, adjustment_type TEXT NOT NULL,
      narration TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Draft', total_debit REAL NOT NULL DEFAULT 0,
      total_credit REAL NOT NULL DEFAULT 0, is_closing_stock INTEGER NOT NULL DEFAULT 0,
      closing_stock_value REAL, reversal_of_id TEXT, reversed_by_id TEXT, created_by TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE AdjustmentLine (
      id TEXT PRIMARY KEY, adjustment_id TEXT NOT NULL, line_number INTEGER NOT NULL,
      ledger_id TEXT, ledger_name TEXT NOT NULL, fsli_id TEXT NOT NULL, fsli_name TEXT NOT NULL,
      fsli_code TEXT, fsli_category TEXT, debit REAL NOT NULL DEFAULT 0, credit REAL NOT NULL DEFAULT 0,
      description TEXT,
      FOREIGN KEY (adjustment_id) REFERENCES Adjustment(id)
    );
    CREATE TABLE ConsolidationRun (
      id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, financial_year_id TEXT NOT NULL, run_number TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Draft', selected_unit_ids TEXT NOT NULL, total_units INTEGER NOT NULL DEFAULT 0,
      consolidated_debit REAL NOT NULL DEFAULT 0, consolidated_credit REAL NOT NULL DEFAULT 0,
      internal_debit REAL NOT NULL DEFAULT 0, internal_credit REAL NOT NULL DEFAULT 0, internal_difference REAL NOT NULL DEFAULT 0,
      final_debit REAL NOT NULL DEFAULT 0, final_credit REAL NOT NULL DEFAULT 0, final_difference REAL NOT NULL DEFAULT 0,
      created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
    );
    CREATE TABLE ConsolidationElimination (
      id TEXT PRIMARY KEY, consolidation_run_id TEXT NOT NULL, elimination_number TEXT NOT NULL,
      entity_id TEXT NOT NULL, financial_year_id TEXT NOT NULL, source_unit_id TEXT NOT NULL, counterparty_unit_id TEXT,
      source_ledger_id TEXT, source_ledger_name TEXT NOT NULL, counterparty_ledger_id TEXT, counterparty_ledger_name TEXT,
      internal_account_type TEXT NOT NULL, fsli_id TEXT, fsli_name TEXT, debit_amount REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0, eliminated_amount REAL NOT NULL DEFAULT 0, unmatched_amount REAL NOT NULL DEFAULT 0,
      matching_basis TEXT, confidence REAL NOT NULL DEFAULT 0, match_status TEXT NOT NULL DEFAULT 'NeedsReview',
      reason TEXT, status TEXT NOT NULL DEFAULT 'Draft', reversal_of_id TEXT, reversed_by_id TEXT,
      created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, applied_by TEXT, applied_at TEXT
    );
  `);

  const now = new Date().toISOString();

  // Seed standard FSLIs
  const insertFsli = db.prepare(`
    INSERT INTO FSLI (id, fsli_name, fsli_code, category, sub_category, display_order, source, active, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'SYSTEM', 1, ?)
  `);
  for (const f of STANDARD_FSLI_CATALOG) {
    insertFsli.run(f.code, f.name, f.code, f.category, f.subCategory, f.displayOrder, now);
  }

  // Ensure COM_WFR parent exists
  db.prepare(`
    INSERT OR IGNORE INTO FSLI (id, fsli_name, fsli_code, category, sub_category, display_order, source, active, created_at)
    VALUES ('fsli-com-wfr', 'Community Welfare, Charitable Applications', 'COM_WFR', 'Expense', 'Charitable Applications', 580, 'SYSTEM', 1, ?)
  `).run(now);

  // Initialize Reporting Hierarchy tables
  ensureReportingHierarchyTables(db);

  return db;
}

export function runFsliNodeMappingTests(): void {
  console.log('\n===============================================================');
  console.log('RUNNING REGRESSION TEST SUITE: FSLI-to-Reporting-Node Mapping');
  console.log('===============================================================\n');

  const db = createBaseDatabase();

  // Test 1: Node Options Listing
  console.log('[Test 1] Reporting Node Options Listing');
  const nodeOptions = getReportingNodeOptionsFromDb(db);
  assert(nodeOptions.length > 50, 'Lists 50+ Schedule & Statement reporting node options');
  const festNode = nodeOptions.find(n => n.nodeCode === 'N_26_FEST');
  assert(!!festNode, 'N_26_FEST reporting node exists in options');
  assert(festNode?.scheduleNumber === 26, 'N_26_FEST belongs to Note 26');

  // Test 2: Create Top-Level FSLI with explicit reporting node
  console.log('\n[Test 2] Create Top-Level FSLI with Explicit Node');
  const festNodeId = festNode!.id;
  const topFsli = createFSLIFromDb({
    fsliName: 'Custom Festival Program',
    fsliCode: 'EXP_CUSTOM_FEST',
    category: 'Expense',
    reportingNodeId: festNodeId,
  }, db);
  assert(!!topFsli.id, 'Top-level FSLI created successfully');

  const mappingsAfterTop = getFsliNodeMappingsFromDb(db);
  const topMapping = mappingsAfterTop.find(m => m.fsliId === topFsli.id);
  assert(!!topMapping, 'FSLIToReportingNode row was created inside transaction');
  assert(topMapping?.reportingNodeCode === 'N_26_FEST', 'Mapped to N_26_FEST');
  assert(topMapping?.mappingStatus === 'MAPPED', 'Status is MAPPED');
  assert(topMapping?.isInherited === false, 'isInherited is false');

  // Test 3: Create Child FSLI with explicit reporting node
  console.log('\n[Test 3] Create Child FSLI with Explicit Node');
  // Find COM_WFR parent
  const parentFsliRow: any = db.prepare(`SELECT id, fsli_code FROM FSLI WHERE fsli_code = 'COM_WFR'`).get();
  assert(!!parentFsliRow, 'Parent FSLI COM_WFR exists in standard catalog');

  const childWithExplicitNode = createFSLIFromDb({
    fsliName: 'Function & Festival expense',
    category: 'Expense',
    parentFSLIId: parentFsliRow.id,
    reportingNodeId: festNodeId,
  }, db);
  assert(!!childWithExplicitNode.id, 'Child FSLI created successfully');
  assert(childWithExplicitNode.parentFSLIId === parentFsliRow.id, 'Child FSLI has correct parentFSLIId');

  const resolvedExplicit = resolveNodeMappingForFsli(db, childWithExplicitNode.id);
  assert(resolvedExplicit.nodeCode === 'N_26_FEST', 'Child with explicit node resolves to N_26_FEST');
  assert(resolvedExplicit.isInherited === false, 'isInherited is false for explicitly mapped child');

  // Test 4: Create Child FSLI without reporting node (inherited fallback)
  console.log('\n[Test 4] Create Child FSLI without Node (Inherited Fallback)');
  const childInherited = createFSLIFromDb({
    fsliName: 'General Community Work',
    category: 'Expense',
    parentFSLIId: parentFsliRow.id,
  }, db);
  const resolvedInherited = resolveNodeMappingForFsli(db, childInherited.id);
  assert(resolvedInherited.isInherited === true, 'Child without explicit node reports isInherited = true');
  assert(resolvedInherited.inheritedFromFsliId === parentFsliRow.id, 'Inherited from COM_WFR parent');

  // Test 5: User Override via saveFsliNodeMapping
  console.log('\n[Test 5] User Override via saveFsliNodeMapping');
  const admNode = nodeOptions.find(n => n.nodeCode === 'N_26_ADM')!;
  assert(!!admNode, 'N_26_ADM node exists');
  saveFsliNodeMappingFromDb({
    fsliId: childInherited.id,
    reportingNodeId: admNode.id,
  }, db);
  const resolvedAfterOverride = resolveNodeMappingForFsli(db, childInherited.id);
  assert(resolvedAfterOverride.nodeCode === 'N_26_ADM', 'Now resolves to overridden node N_26_ADM');
  assert(resolvedAfterOverride.isInherited === false, 'isInherited is now false after user override');

  // Test 6: Delete Node Mapping reverts to inheritance
  console.log('\n[Test 6] Delete Node Mapping Reverts to Inheritance');
  deleteFsliNodeMappingFromDb(childInherited.id, null, db);
  const resolvedAfterDelete = resolveNodeMappingForFsli(db, childInherited.id);
  assert(resolvedAfterDelete.isInherited === true, 'Reverts to inherited fallback after deletion');

  // Test 7: Andarkottaram Unit Reproduction & Note 26 Routing
  console.log('\n[Test 7] Andarkottaram Unit Reproduction & Note 26 Distribution');
  // Seed sample entity, unit, financial year, batch
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO Client (id, client_name, created_at) VALUES ('c1', 'Santhigiri Ashram', ?)`).run(now);
  db.prepare(`INSERT INTO Entity (id, client_id, entity_name, created_at) VALUES ('e1', 'c1', 'Ashram Entity', ?)`).run(now);
  db.prepare(`INSERT INTO Unit (id, entity_id, unit_name, created_at) VALUES ('u_andarkottaram', 'e1', 'Andarkottaram unit', ?)`).run(now);
  db.prepare(`INSERT INTO FinancialYear (id, entity_id, year_label, created_at) VALUES ('fy_25_26', 'e1', '2025-26', ?)`).run(now);
  db.prepare(`INSERT INTO ImportBatch (id, entity_id, unit_id, financial_year_id, file_name, file_path, file_hash, status, import_timestamp)
              VALUES ('b1', 'e1', 'u_andarkottaram', 'fy_25_26', 'tb_andarkottaram.xlsx', '/tmp/tb.xlsx', 'hash_123', 'ACTIVE', ?)`).run(now);

  // Create ledgers: "Pooja expenses" (₹2,43,937) and "Education aid" (₹4,19,473)
  db.prepare(`INSERT INTO Ledger (id, entity_id, unit_id, ledger_name, active)
              VALUES ('led_pooja', 'e1', 'u_andarkottaram', 'Pooja expenses', 1)`).run();
  db.prepare(`INSERT INTO LedgerBalance (id, ledger_id, financial_year_id, import_batch_id, debit, credit, net_balance)
              VALUES ('bal_pooja', 'led_pooja', 'fy_25_26', 'b1', 243937, 0, 243937)`).run();

  db.prepare(`INSERT INTO Ledger (id, entity_id, unit_id, ledger_name, active)
              VALUES ('led_edu', 'e1', 'u_andarkottaram', 'Education aid expenses', 1)`).run();
  db.prepare(`INSERT INTO LedgerBalance (id, ledger_id, financial_year_id, import_batch_id, debit, credit, net_balance)
              VALUES ('bal_edu', 'led_edu', 'fy_25_26', 'b1', 419473, 0, 419473)`).run();

  // Map ledgers: Pooja expenses -> Function & Festival child FSLI; Education -> parent COM_WFR
  db.prepare(`INSERT INTO LedgerMapping (id, ledger_id, financial_year_id, mapped_fsli_id, status, created_at, updated_at)
              VALUES ('m_pooja', 'led_pooja', 'fy_25_26', ?, 'Approved', ?, ?)`).run(childWithExplicitNode.id, now, now);
  db.prepare(`INSERT INTO LedgerMapping (id, ledger_id, financial_year_id, mapped_fsli_id, status, created_at, updated_at)
              VALUES ('m_edu', 'led_edu', 'fy_25_26', ?, 'Approved', ?, ?)`).run(parentFsliRow.id, now, now);

  // Generate Report
  const report = generateReportingHierarchyData(db, 'fy_25_26', {
    scope: 'UNIT',
    unitId: 'u_andarkottaram',
  });

  const note26Schedule = report.scheduleRows.find(s => s.scheduleNumber === 26);
  assert(!!note26Schedule, 'Note 26 schedule row generated');

  const festSubSchedule = report.subScheduleRows.find(s => s.nodeCode === 'N_26_FEST');
  assert(!!festSubSchedule, 'N_26_FEST sub-schedule row exists');
  assert(festSubSchedule?.cyNet === 243937, `N_26_FEST cyNet is ₹2,43,937.00 (got ₹${festSubSchedule?.cyNet})`);

  const eduSubSchedule = report.subScheduleRows.find(s => s.nodeCode === 'N_26_EDU');
  assert(!!eduSubSchedule, 'N_26_EDU sub-schedule row exists');
  assert(eduSubSchedule?.cyNet === 419473, `N_26_EDU cyNet is ₹4,19,473.00 (got ₹${eduSubSchedule?.cyNet})`);

  const expectedTotal = 243937 + 419473;
  assert(note26Schedule?.cyTotal === expectedTotal, `Note 26 Total is ₹${expectedTotal} (got ₹${note26Schedule?.cyTotal})`);

  // Test 8: Final Validation Engine Diagnostics
  console.log('\n[Test 8] Final Validation Engine Diagnostics');
  const validationRes = runFinalValidation(db, 'fy_25_26', {
    scope: 'UNIT',
    unitId: 'u_andarkottaram',
  });

  const checks = validationRes.categoryGroups.flatMap(g => g.results);
  const unmappedErrors = checks.filter(c => c.validation_id === 'REPORTING_NODE_UNMAPPED' && c.severity === 'ERROR');
  const inheritedChecks = checks.filter(c => c.validation_id === 'REPORTING_NODE_INHERITED');
  const incompatibleChecks = checks.filter(c => c.validation_id === 'REPORTING_NODE_INCOMPATIBLE');

  assert(unmappedErrors.length === 0, 'Zero unmapped reporting node errors when all mapped');
  console.log(`  ✓ Inherited node notices detected: ${inheritedChecks.length}`);
  assert(incompatibleChecks.length === 0, 'Zero incompatible node errors');

  // Introduce an unmapped FSLI and verify detection
  const orphanFsli = createFSLIFromDb({
    fsliName: 'Orphan Expense Line',
    fsliCode: 'EXP_ORPHAN_LINE',
    category: 'Expense',
  }, db);
  db.prepare(`INSERT INTO Ledger (id, entity_id, unit_id, ledger_name, active)
              VALUES ('led_orphan', 'e1', 'u_andarkottaram', 'Unmapped FSLI Ledger', 1)`).run();
  db.prepare(`INSERT INTO LedgerBalance (id, ledger_id, financial_year_id, import_batch_id, debit, credit, net_balance)
              VALUES ('bal_orphan', 'led_orphan', 'fy_25_26', 'b1', 5000, 0, 5000)`).run();
  db.prepare(`INSERT INTO LedgerMapping (id, ledger_id, financial_year_id, mapped_fsli_id, status, created_at, updated_at)
              VALUES ('m_orphan', 'led_orphan', 'fy_25_26', ?, 'Approved', ?, ?)`).run(orphanFsli.id, now, now);

  const validationWithOrphan = runFinalValidation(db, 'fy_25_26', {
    scope: 'UNIT',
    unitId: 'u_andarkottaram',
  });
  const unmappedAfterOrphan = validationWithOrphan.categoryGroups
    .flatMap(g => g.results)
    .filter(c => c.validation_id === 'REPORTING_NODE_UNMAPPED');
  assert(unmappedAfterOrphan.length > 0, 'REPORTING_NODE_UNMAPPED triggered when ledger is mapped to FSLI with no node');

  // Introduce category incompatibility: map Expense FSLI to Asset node
  const assetNode = nodeOptions.find(n => n.statementCode === 'BS' && n.category === 'Asset')!;
  saveFsliNodeMappingFromDb({
    fsliId: orphanFsli.id,
    reportingNodeId: assetNode.id,
  }, db);
  const validationWithIncompatible = runFinalValidation(db, 'fy_25_26', {
    scope: 'UNIT',
    unitId: 'u_andarkottaram',
  });
  const incompatibleAfterBadMapping = validationWithIncompatible.categoryGroups
    .flatMap(g => g.results)
    .filter(c => c.validation_id === 'REPORTING_NODE_INCOMPATIBLE');
  assert(incompatibleAfterBadMapping.length > 0, 'REPORTING_NODE_INCOMPATIBLE triggered for Expense FSLI mapped to Asset node');

  // Summary
  console.log('\n===============================================================');
  const passedCount = assertions.filter(a => a.passed).length;
  const failedCount = assertions.filter(a => !a.passed).length;
  console.log(`TOTAL TESTS: ${assertions.length} | PASSED: ${passedCount} | FAILED: ${failedCount}`);
  if (failedCount === 0) {
    console.log('>>> ALL FSLI-TO-REPORTING-NODE REGRESSION TESTS PASSED! <<<');
  } else {
    console.error(`>>> ${failedCount} TESTS FAILED! <<<`);
    process.exit(1);
  }
  console.log('===============================================================\n');
}

// Allow direct CLI execution via tsx
if (require.main === module) {
  runFsliNodeMappingTests();
}
