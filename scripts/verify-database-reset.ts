/**
 * Verification for the "fresh database after uninstall + reinstall" behaviour.
 *
 * Runs the REAL database code (initDatabase, seeding, saveTrialBalance) and the
 * REAL reset module against an isolated temporary APPDATA folder. It never
 * touches the user's real %APPDATA%\accounting-app database.
 *
 * Run with:  powershell -ExecutionPolicy Bypass -File scripts/verify-database-reset.ps1
 * (bundles this file with esbuild and runs it with Electron's Node runtime so
 * that the Electron-ABI better-sqlite3 binary can be loaded).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as electron from 'electron';
import Database from 'better-sqlite3';
import * as XLSX from 'xlsx';
import {
  DATABASE_FILE_NAME,
  applyPendingDatabaseReset,
  getDatabaseFilePaths,
  isDatabaseResetPending,
  scheduleDatabaseResetOnUninstall,
} from '../src/db-reset';
import { initDatabase, closeDatabase, getDatabase, saveTrialBalance } from '../src/database';
import { STANDARD_FSLI_CATALOG } from '../src/standard-fsli';
import { REPORTING_NODES, REPORTING_SCHEDULES, REPORTING_STATEMENTS } from '../src/reporting-hierarchy-master-data';

const EXPECTED_TABLES = [
  '_db_info', 'Client', 'Entity', 'Unit', 'FinancialYear', 'ImportBatch', 'TallyGroup', 'Ledger',
  'LedgerBalance', 'FSLI', 'MappingRule', 'LedgerMapping', 'LedgerClassification', 'RegroupingRule',
  'RegroupingResult', 'RegroupingAudit', 'Adjustment', 'AdjustmentLine', 'AdjustmentAudit',
  'ConsolidationRun', 'ConsolidationElimination', 'ConsolidationEliminationLine', 'ConsolidationAudit',
  'ReportingStatement', 'ReportingSchedule', 'ReportingNode', 'FSLIToReportingNode', 'LedgerReportingOverride',
];

const EXPECTED_INDEXES = [
  'idx_ledger_mapping_ledger', 'idx_ledger_mapping_fy', 'idx_ledger_mapping_fsli', 'idx_ledger_mapping_status',
  'idx_mapping_rule_scope', 'idx_mapping_rule_active', 'idx_fsli_category', 'idx_classification_ledger',
  'idx_classification_fy', 'idx_classification_status', 'idx_classification_source', 'idx_regrouping_ledger',
  'idx_regrouping_fy', 'idx_regrouping_unit', 'idx_regrouping_status', 'idx_regrouping_rule_act',
  'idx_regrouping_audit_res', 'idx_adjustment_fy', 'idx_adjustment_unit', 'idx_adjustment_status',
  'idx_adjustment_type', 'idx_adjustment_num', 'idx_adj_line_adj', 'idx_adj_line_fsli', 'idx_adj_audit_adj',
  'idx_consol_run_fy', 'idx_consol_run_status', 'idx_consol_run_num', 'idx_elim_run', 'idx_elim_fy',
  'idx_elim_src_unit', 'idx_elim_status', 'idx_elim_match_status', 'idx_elim_type', 'idx_elim_line_elim',
  'idx_consol_audit_run', 'idx_consol_audit_elim',
];

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) { passed++; console.log(`  PASS  ${name}${detail ? ` (${detail})` : ''}`); }
  else { failed++; console.log(`  FAIL  ${name}${detail ? ` (${detail})` : ''}`); }
}
const count = (db: Database.Database, sql: string, ...p: unknown[]): number =>
  (db.prepare(sql).get(...p) as { c: number }).c;

async function main(): Promise<void> {
  // Safety: must run under ELECTRON_RUN_AS_NODE, where `app` is unavailable and
  // database.ts falls back to %APPDATA%, which we redirect to a temp folder.
  if ((electron as unknown as { app?: unknown }).app) {
    throw new Error('Refusing to run: Electron app context detected (would use real userData).');
  }
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-db-reset-'));
  process.env.APPDATA = tmpRoot;
  const userData = path.join(tmpRoot, 'accounting-app');
  const dbFile = path.join(userData, DATABASE_FILE_NAME);
  console.log(`Isolated userData: ${userData}\n`);

  try {
    // ── 1. Existing install: create an "old" database with user data ─────
    console.log('[1] Existing installation with user data');
    initDatabase();
    const db1 = getDatabase();
    db1.prepare(`INSERT INTO Client (id, client_name, created_at) VALUES ('old-sentinel', 'OLD DATA', ?)`).run(new Date().toISOString());
    db1.exec(`CREATE TABLE legacy_obsolete_table (x INTEGER)`);
    fs.writeFileSync(path.join(userData, 'unrelated-user-file.txt'), 'keep me');
    fs.mkdirSync(path.join(userData, 'Local Storage'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'Local Storage', 'keep.log'), 'keep me');
    check('old DB file exists', fs.existsSync(dbFile));
    check('WAL sidecar exists while open', fs.existsSync(dbFile + '-wal'));

    // ── 2. Ordinary relaunch must NOT reset ─────────────────────────────
    console.log('\n[2] Ordinary relaunch (no uninstall)');
    closeDatabase();
    const noop = applyPendingDatabaseReset(userData);
    check('no reset attempted without marker', !noop.attempted);
    initDatabase();
    check('existing data preserved', count(getDatabase(), `SELECT COUNT(*) c FROM Client WHERE id='old-sentinel'`) === 1);

    // ── 3. Uninstall hook while DB is still held open (locked) ──────────
    console.log('\n[3] Uninstall hook while database is locked by a running instance');
    const locked = scheduleDatabaseResetOnUninstall(userData);
    const allGone = getDatabaseFilePaths(userData).every((f) => !fs.existsSync(f));
    const noneTouched = fs.existsSync(dbFile) && fs.existsSync(dbFile + '-wal');
    check('no partial deletion (all-or-nothing)', allGone || noneTouched,
      allGone ? 'OS allowed deletion' : `deletion deferred: ${locked.failed.map((f) => path.basename(f.file)).join(', ')}`);
    check('marker kept when deletion deferred', allGone ? !isDatabaseResetPending(userData) : isDatabaseResetPending(userData));
    closeDatabase();

    // ── 4. Uninstall hook with DB closed (normal case) ──────────────────
    console.log('\n[4] Uninstall hook with database closed (leftover -wal/-shm from a crash)');
    fs.writeFileSync(dbFile + '-wal', 'stale');
    fs.writeFileSync(dbFile + '-shm', 'stale');
    const res = scheduleDatabaseResetOnUninstall(userData);
    check('reset completed', res.completed, `deleted: ${res.deleted.map((f) => path.basename(f)).join(', ') || 'none (already deleted)'}`);
    check('accounting.db removed', !fs.existsSync(dbFile));
    check('accounting.db-wal removed', !fs.existsSync(dbFile + '-wal'));
    check('accounting.db-shm removed', !fs.existsSync(dbFile + '-shm'));
    check('marker cleared', !isDatabaseResetPending(userData));
    check('unrelated user file untouched', fs.existsSync(path.join(userData, 'unrelated-user-file.txt')));
    check('other app data (Local Storage) untouched', fs.existsSync(path.join(userData, 'Local Storage', 'keep.log')));

    // ── 5. Deferred path: marker present at next launch ─────────────────
    console.log('\n[5] Deferred reset applied at first launch after reinstall');
    initDatabase();
    getDatabase().prepare(`INSERT INTO Client (id, client_name, created_at) VALUES ('old-sentinel', 'OLD DATA', ?)`).run(new Date().toISOString());
    closeDatabase();
    fs.writeFileSync(path.join(userData, '.database-reset-pending'), '{"reason":"test"}');
    const deferred = applyPendingDatabaseReset(userData);
    check('pending reset applied on launch', deferred.attempted && deferred.completed);
    check('marker cleared after launch reset', !isDatabaseResetPending(userData));

    // ── 6. Fresh database fully initialized ─────────────────────────────
    console.log('\n[6] Fresh database created on first launch after reinstall');
    initDatabase();
    const db = getDatabase();
    check('fresh DB file created', fs.existsSync(dbFile));
    check('old data gone', count(db, `SELECT COUNT(*) c FROM Client WHERE id='old-sentinel'`) === 0);
    check('obsolete legacy table gone', count(db, `SELECT COUNT(*) c FROM sqlite_master WHERE name='legacy_obsolete_table'`) === 0);
    const tables = new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as { name: string }[]).map((r) => r.name));
    const missingT = EXPECTED_TABLES.filter((t) => !tables.has(t));
    check(`all ${EXPECTED_TABLES.length} tables exist`, missingT.length === 0, missingT.join(', '));
    const idx = new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type='index'`).all() as { name: string }[]).map((r) => r.name));
    const missingI = EXPECTED_INDEXES.filter((i) => !idx.has(i));
    check(`all ${EXPECTED_INDEXES.length} indexes exist`, missingI.length === 0, missingI.join(', '));
    check('foreign keys enabled', (db.pragma('foreign_keys', { simple: true }) as number) === 1);
    check('journal_mode = wal', db.pragma('journal_mode', { simple: true }) === 'wal');
    check('integrity_check ok', db.pragma('integrity_check', { simple: true }) === 'ok');
    check('foreign_key_check clean', (db.pragma('foreign_key_check') as unknown[]).length === 0);
    const ver = db.prepare(`SELECT value FROM _db_info WHERE key='schema_version'`).get() as { value: string } | undefined;
    check('schema_version recorded', !!ver, ver?.value);
    check('default Client', count(db, `SELECT COUNT(*) c FROM Client WHERE id='default-client'`) === 1);
    check('default Entity', count(db, `SELECT COUNT(*) c FROM Entity WHERE id='default-entity'`) === 1);
    check('default Unit', count(db, `SELECT COUNT(*) c FROM Unit WHERE id='default-unit'`) === 1);
    const fsli = count(db, `SELECT COUNT(*) c FROM FSLI WHERE source='SYSTEM'`);
    check('standard FSLI masters seeded', fsli === STANDARD_FSLI_CATALOG.length, `${fsli}/${STANDARD_FSLI_CATALOG.length}`);
    const st = count(db, `SELECT COUNT(*) c FROM ReportingStatement`);
    check('reporting statements seeded', st === REPORTING_STATEMENTS.length, `${st}/${REPORTING_STATEMENTS.length}`);
    const sc = count(db, `SELECT COUNT(*) c FROM ReportingSchedule`);
    check('reporting schedules seeded', sc === REPORTING_SCHEDULES.length, `${sc}/${REPORTING_SCHEDULES.length}`);
    const nd = count(db, `SELECT COUNT(*) c FROM ReportingNode`);
    check('reporting nodes seeded', nd === REPORTING_NODES.length, `${nd}/${REPORTING_NODES.length}`);
    const fm = count(db, `SELECT COUNT(*) c FROM FSLIToReportingNode`);
    check('FSLI → reporting node mappings seeded', fm > 0, String(fm));

    // ── 7. Trial balance import into the fresh DB ───────────────────────
    console.log('\n[7] Trial balance import using the bundled standalone importer (no Python)');
    const importer = path.resolve(__dirname, '..', 'python', 'dist', 'tally_import.exe');
    if (!fs.existsSync(importer)) {
      check('tally_import.exe present', false, importer);
    } else {
      const tbPath = path.join(tmpRoot, 'Sample Trial Balance.xlsx');
      const ws = XLSX.utils.aoa_to_sheet([
        ['Verification Co'], ['Trial Balance 1-Apr-2025 to 31-Mar-2026'],
        ['Particulars', 'Debit', 'Credit'],
        ['Capital Account', null, 100000],
        ['Sales Accounts', null, 250000],
        ['Purchase Accounts', 180000, null],
        ['Cash-in-Hand', 70000, null],
        ['Sundry Debtors', 100000, null],
        ['Grand Total', 350000, 350000],
      ]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Trial Balance');
      XLSX.writeFile(wb, tbPath);
      const out = execFileSync(importer, [tbPath], { encoding: 'utf8', windowsHide: true, maxBuffer: 50 * 1024 * 1024 });
      const parsed = JSON.parse(out);
      check('importer parsed workbook', parsed.success === true, parsed.error || '');
      const saved = saveTrialBalance(parsed);
      check('saveTrialBalance succeeded', saved.success === true, (saved as { error?: string }).error || '');
      check('ImportBatch row created', count(db, `SELECT COUNT(*) c FROM ImportBatch`) === 1);
      const lb = count(db, `SELECT COUNT(*) c FROM LedgerBalance`);
      check('ledger balances stored', lb > 0, `${lb} rows`);
    }
    closeDatabase();
  } finally {
    closeDatabase();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Verification crashed:', err);
  process.exit(1);
});
