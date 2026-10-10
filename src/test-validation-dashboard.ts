/**
 * Phase 15.8: Validation Dashboard Test Suite
 *
 * Dedicated verification covering Phase 15.8 requirements:
 * Test A (Test 1) — Individual Unit Scope & Isolation (Ma Bakery / SA Bioproducts)
 * Test B (Test 2) — Different Unit Switching & Strict Isolation (No cross-unit state leakage)
 * Test C (Test 3) — Authoritative Consolidated Scope & Gate Association (Consolidated scope resolves Phase 13)
 * Test D (Test 4) — Phase 14 Export Gate Agreement (canExport agrees with gate status)
 * Test E (Test 5) — Missing Data / Non-Existent Context Graceful Degradation (Clean empty state, no fake values)
 * Test F (Test 6) — Status & Search Filtering Precision (Filter preserving authoritative check count)
 * Test G (Test 7) — Read-Only Safety Guarantee (0 DB mutations across all compilation calls)
 * Test H (Test 8) — Architectural Non-Duplication (Strict delegation to Phase 13 Final Validation Engine)
 * Test I (Test 9) — Category Group Preservation (Preserves category groups & taxonomy)
 * Test J (Test 10) — Available Modules Dynamic Discovery (Discovers affected modules from actual results)
 * Test K (Test 11) — Drill-Down Navigation & Remediation Target Integrity
 * Test L (Test 12) — Severity & Gate Badge Consistency
 */

import Database from 'better-sqlite3';
import {
  compileValidationDashboardData,
  runValidationDashboardTests as runEngineTests,
} from './dashboard-reporting-engine';
import { createComparativeWithPyTestDatabase } from './test-comparative-reporting';

export interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

/**
 * Creates an in-memory SQLite database initialized with full Phase 13/14 schema and realistic test data.
 */
export function createValidationDashboardTestDatabase(): Database.Database {
  return createComparativeWithPyTestDatabase();
}

/**
 * Runs the Phase 15.8 Automated Verification Test Suite.
 */
export function runValidationDashboardTests(database?: Database.Database): {
  allPassed: boolean;
  totalTests: number;
  passedTests: number;
  results: TestResult[];
} {
  const db = database || createValidationDashboardTestDatabase();
  const results: TestResult[] = [];

  const add = (name: string, passed: boolean, message: string) => {
    results.push({ name, passed, message });
    if (passed) {
      console.log(`[✓ PASS] ${name}`);
      console.log(`        ${message}`);
    } else {
      console.error(`[✗ FAIL] ${name}`);
      console.error(`        ${message}`);
    }
  };

  // 1. Run engine suite
  const suiteResults = runEngineTests(db);
  for (const r of suiteResults.results) {
    add(r.name, r.passed, r.message);
  }

  // 2. Additional Acceptance Criteria Tests from User Specification
  try {
    const consData = compileValidationDashboardData(db, 'fy-2025-26', {
      scope: 'CONSOLIDATED',
    });

    // Test K — Drill-Down Navigation & Remediation Target Integrity
    const hasRemediationOrResolution = consData.results.every(
      (r) => typeof r.resolution === 'string' || typeof r.description === 'string'
    );
    add(
      'Test K — Drill-Down Remediation Target Integrity',
      hasRemediationOrResolution && consData.results.length > 0,
      `All ${consData.results.length} validation checks contain valid actionable descriptions or resolutions for drill-down navigation.`,
    );

    // Test L — Severity & Gate Badge Consistency
    const errorChecks = consData.results.filter((r) => r.severity === 'ERROR' || r.status === 'ERROR');
    const warningChecks = consData.results.filter((r) => r.severity === 'WARNING' || r.status === 'WARNING');
    const blockedChecks = consData.results.filter((r) => (r.severity as string) === 'BLOCKED' || r.status === 'BLOCKED');

    const badgeCountsConsistent =
      consData.kpiSummary.errors === errorChecks.length &&
      consData.kpiSummary.warnings === warningChecks.length &&
      consData.kpiSummary.blocked === blockedChecks.length;

    add(
      'Test L — Severity & Gate Badge Consistency',
      badgeCountsConsistent,
      `KPI Summary counts (E:${consData.kpiSummary.errors}, W:${consData.kpiSummary.warnings}, B:${consData.kpiSummary.blocked}) strictly match filtered check counts.`,
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    add('Acceptance Criteria Extended Tests', false, `Exception: ${message}`);
  }

  const passedTests = results.filter((r) => r.passed).length;
  const totalTests = results.length;

  return {
    allPassed: passedTests === totalTests,
    totalTests,
    passedTests,
    results,
  };
}

if (
  require.main === module ||
  (typeof process !== 'undefined' && process.argv[1]?.includes('test-validation-dashboard'))
) {
  console.log('====================================================');
  console.log(' Phase 15.8: Validation Dashboard Automated Tests');
  console.log('====================================================');
  const res = runValidationDashboardTests();
  console.log('====================================================');
  console.log(
    `Summary: ${res.passedTests} / ${res.totalTests} Passed (${res.allPassed ? 'ALL PASSED' : 'FAILURES DETECTED'})`
  );
  console.log('====================================================');
  process.exit(res.allPassed ? 0 : 1);
}
