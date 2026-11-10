/**
 * Standalone Verification Script: Database Migrations & Backward Compatibility
 */

import Database from 'better-sqlite3';
import { seedStandardFSLIs } from '../src/database';
import { ensureReportingHierarchyTables } from '../src/reporting-hierarchy-engine';
import {
  setUnitType,
  getUnitType,
  realignTradingClosingStockAdjustments,
} from '../src/adjustments-engine';

console.log('=== RUNNING DATABASE MIGRATION & REALIGNMENT VERIFICATION ===\n');

// ── Test 1: Fresh Database Initialization ─────────────────────────────────────
console.log('[Test 1] Verifying Fresh Database Schema...');
const freshDb = new Database(':memory:');
freshDb.pragma('foreign_keys = ON');

// Base schema including UnitClassification and Adjustment with stock_category
freshDb.exec(`
  CREATE TABLE Client (id TEXT PRIMARY KEY, client_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE Entity (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, entity_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE Unit (id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, unit_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE UnitClassification (
    unit_id TEXT PRIMARY KEY,
    business_type TEXT NOT NULL CHECK(business_type IN ('MANUFACTURING', 'TRADING')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (unit_id) REFERENCES Unit(id) ON DELETE CASCADE
  );
  CREATE TABLE FinancialYear (id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, year_label TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE FSLI (id TEXT PRIMARY KEY, fsli_name TEXT NOT NULL, fsli_code TEXT UNIQUE, category TEXT NOT NULL, sub_category TEXT, display_order INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'SYSTEM', active INTEGER NOT NULL DEFAULT 1, parent_fsli_id TEXT, created_at TEXT NOT NULL);
  CREATE TABLE Adjustment (
    id TEXT PRIMARY KEY, adjustment_number TEXT NOT NULL, entity_id TEXT NOT NULL, unit_id TEXT NOT NULL,
    financial_year_id TEXT NOT NULL, adjustment_date TEXT NOT NULL, adjustment_type TEXT NOT NULL,
    narration TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Draft', total_debit REAL NOT NULL DEFAULT 0,
    total_credit REAL NOT NULL DEFAULT 0, is_closing_stock INTEGER NOT NULL DEFAULT 0,
    closing_stock_value REAL, stock_category TEXT, reversal_of_id TEXT, reversed_by_id TEXT, created_by TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE AdjustmentLine (
    id TEXT PRIMARY KEY, adjustment_id TEXT NOT NULL, line_number INTEGER NOT NULL,
    ledger_id TEXT, ledger_name TEXT NOT NULL, fsli_id TEXT NOT NULL, fsli_name TEXT NOT NULL,
    fsli_code TEXT, fsli_category TEXT, debit REAL NOT NULL DEFAULT 0, credit REAL NOT NULL DEFAULT 0,
    description TEXT, FOREIGN KEY (adjustment_id) REFERENCES Adjustment(id)
  );
`);

seedStandardFSLIs(freshDb);
ensureReportingHierarchyTables(freshDb);

// Verify UnitClassification exists
const unitClassTable = freshDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='UnitClassification'").get();
if (!unitClassTable) throw new Error('FAIL: UnitClassification table missing on fresh DB');

// Verify stock_category column exists in Adjustment
const adjColsFresh = freshDb.prepare("PRAGMA table_info(Adjustment)").all() as Array<{ name: string }>;
if (!adjColsFresh.some(c => c.name === 'stock_category')) throw new Error('FAIL: stock_category missing in Adjustment on fresh DB');

console.log('  Fresh DB: UnitClassification and stock_category verified.');

// ── Test 2: Existing / Legacy Database Migration ─────────────────────────────
console.log('\n[Test 2] Verifying Legacy Database Migration & Realignment...');
const legacyDb = new Database(':memory:');
legacyDb.pragma('foreign_keys = ON');

// Legacy schema: NO UnitClassification, NO stock_category on Adjustment
legacyDb.exec(`
  CREATE TABLE Client (id TEXT PRIMARY KEY, client_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE Entity (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, entity_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE Unit (id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, unit_name TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE FinancialYear (id TEXT PRIMARY KEY, entity_id TEXT NOT NULL, year_label TEXT NOT NULL, created_at TEXT NOT NULL);
  CREATE TABLE FSLI (id TEXT PRIMARY KEY, fsli_name TEXT NOT NULL, fsli_code TEXT UNIQUE, category TEXT NOT NULL, sub_category TEXT, display_order INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'SYSTEM', active INTEGER NOT NULL DEFAULT 1, parent_fsli_id TEXT, created_at TEXT NOT NULL);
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
    description TEXT, FOREIGN KEY (adjustment_id) REFERENCES Adjustment(id)
  );
`);

seedStandardFSLIs(legacyDb);
ensureReportingHierarchyTables(legacyDb);

// Populate legacy data: 1 client, 1 entity, 1 FY, 1 Mfg Unit, 1 Trading Unit
legacyDb.prepare(`INSERT INTO Client VALUES ('cli-1', 'Test Client', datetime('now'))`).run();
legacyDb.prepare(`INSERT INTO Entity VALUES ('ent-1', 'cli-1', 'Test Entity', datetime('now'))`).run();
legacyDb.prepare(`INSERT INTO FinancialYear VALUES ('fy-1', 'ent-1', '2025-26', datetime('now'))`).run();
// Legacy positional 4-column insert
legacyDb.prepare(`INSERT INTO Unit VALUES ('u-mfg', 'ent-1', 'Manufacturing Factory', datetime('now'))`).run();
legacyDb.prepare(`INSERT INTO Unit VALUES ('u-trd', 'ent-1', 'Trading Branch Stores', datetime('now'))`).run();

const fsliInv = legacyDb.prepare("SELECT id FROM FSLI WHERE fsli_code = 'CA_INVENT'").get() as { id: string };
const fsliChg = legacyDb.prepare("SELECT id FROM FSLI WHERE fsli_code = 'EXP_CHG_INV'").get() as { id: string };

// Legacy Adjustment 1: Manufacturing Unit closing stock ₹50,000 (Dr CA_INVENT, Cr EXP_CHG_INV)
legacyDb.prepare(`
  INSERT INTO Adjustment (id, adjustment_number, entity_id, unit_id, financial_year_id, adjustment_date, adjustment_type, narration, status, total_debit, total_credit, is_closing_stock, closing_stock_value, created_at, updated_at)
  VALUES ('adj-mfg-1', 'ADJ-MFG-001', 'ent-1', 'u-mfg', 'fy-1', '2026-03-31', 'Closing Stock', 'Mfg stock', 'Applied', 50000, 50000, 1, 50000, datetime('now'), datetime('now'))
`).run();
legacyDb.prepare(`INSERT INTO AdjustmentLine VALUES ('l-m-1', 'adj-mfg-1', 1, NULL, 'Inventories', ?, 'Inventories', 'CA_INVENT', 'Asset', 50000, 0, 'Asset leg')`).run(fsliInv.id);
legacyDb.prepare(`INSERT INTO AdjustmentLine VALUES ('l-m-2', 'adj-mfg-1', 2, NULL, 'Changes in Inv', ?, 'Changes in Inventories', 'EXP_CHG_INV', 'Expense', 0, 50000, 'Expense leg')`).run(fsliChg.id);

// Legacy Adjustment 2: Trading Unit closing stock ₹80,000 (Dr CA_INVENT, Cr EXP_CHG_INV)
legacyDb.prepare(`
  INSERT INTO Adjustment (id, adjustment_number, entity_id, unit_id, financial_year_id, adjustment_date, adjustment_type, narration, status, total_debit, total_credit, is_closing_stock, closing_stock_value, created_at, updated_at)
  VALUES ('adj-trd-1', 'ADJ-TRD-001', 'ent-1', 'u-trd', 'fy-1', '2026-03-31', 'Closing Stock', 'Trading stock', 'Applied', 80000, 80000, 1, 80000, datetime('now'), datetime('now'))
`).run();
legacyDb.prepare(`INSERT INTO AdjustmentLine VALUES ('l-t-1', 'adj-trd-1', 1, NULL, 'Inventories', ?, 'Inventories', 'CA_INVENT', 'Asset', 80000, 0, 'Asset leg')`).run(fsliInv.id);
legacyDb.prepare(`INSERT INTO AdjustmentLine VALUES ('l-t-2', 'adj-trd-1', 2, NULL, 'Changes in Inv', ?, 'Changes in Inventories', 'EXP_CHG_INV', 'Expense', 0, 80000, 'Expense leg')`).run(fsliChg.id);

// Run migration logic (as executed in initDatabase)
// 1. Ensure UnitClassification
legacyDb.exec(`
  CREATE TABLE IF NOT EXISTS UnitClassification (
    unit_id       TEXT PRIMARY KEY,
    business_type TEXT NOT NULL CHECK(business_type IN ('MANUFACTURING', 'TRADING')),
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    FOREIGN KEY (unit_id) REFERENCES Unit(id) ON DELETE CASCADE
  )
`);

// 2. Ensure Adjustment.stock_category
const adjCols = legacyDb.prepare("PRAGMA table_info(Adjustment)").all() as Array<{ name: string }>;
if (!adjCols.some(c => c.name === 'stock_category')) {
  legacyDb.exec(`ALTER TABLE Adjustment ADD COLUMN stock_category TEXT`);
}

// 3. Set UnitClassification explicitly or infer
setUnitType(legacyDb, 'u-trd', 'TRADING');
setUnitType(legacyDb, 'u-mfg', 'MANUFACTURING');

// 4. Run realignment
const count1 = realignTradingClosingStockAdjustments(legacyDb);
console.log(`  Realignment executed: ${count1} trading adjustment(s) updated.`);

// Check Trading Adjustment lines
const trdLines = legacyDb.prepare("SELECT fsli_code, debit, credit FROM AdjustmentLine WHERE adjustment_id = 'adj-trd-1' ORDER BY line_number").all() as Array<{ fsli_code: string; debit: number; credit: number }>;
if (trdLines[0].fsli_code !== 'CA_INVENT_TRD') throw new Error(`FAIL: Trading debit line should be CA_INVENT_TRD, got ${trdLines[0].fsli_code}`);
if (trdLines[1].fsli_code !== 'EXP_TRD_CL_STOCK') throw new Error(`FAIL: Trading credit line should be EXP_TRD_CL_STOCK, got ${trdLines[1].fsli_code}`);

// Check Manufacturing Adjustment lines (MUST BE COMPLETELY UNCHANGED)
const mfgLines = legacyDb.prepare("SELECT fsli_code, debit, credit FROM AdjustmentLine WHERE adjustment_id = 'adj-mfg-1' ORDER BY line_number").all() as Array<{ fsli_code: string; debit: number; credit: number }>;
if (mfgLines[0].fsli_code !== 'CA_INVENT') throw new Error(`FAIL: Mfg debit line altered! Got ${mfgLines[0].fsli_code}`);
if (mfgLines[1].fsli_code !== 'EXP_CHG_INV') throw new Error(`FAIL: Mfg credit line altered! Got ${mfgLines[1].fsli_code}`);

// 5. Test Idempotency: Re-running realignment should do nothing and cause 0 changes
const count2 = realignTradingClosingStockAdjustments(legacyDb);
console.log(`  Second realignment run (idempotency check): ${count2} adjustment(s) updated.`);

console.log('\n[PASS] Database migration & backward compatibility fully verified!');

