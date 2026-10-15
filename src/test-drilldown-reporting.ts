/**
 * Phase 15.9: Automated Verification Test Suite for Drilldown Reporting Module
 */

import Database from 'better-sqlite3';
import {
  getFinancialDrilldown,
  runDrilldownEngineTests as runEngineTests,
} from './drilldown-reporting-engine';
import { createComparativeWithPyTestDatabase } from './test-comparative-reporting';

export interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

export function createDrilldownTestDatabase(): Database.Database {
  return createComparativeWithPyTestDatabase();
}

export function runDrilldownReportingTests(database?: Database.Database): {
  allPassed: boolean;
  totalTests: number;
  passedTests: number;
  results: TestResult[];
} {
  const db = database || createDrilldownTestDatabase();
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

  // 1. Run core engine suite
  const suiteResults = runEngineTests(db);
  for (const r of suiteResults.results) {
    add(r.name, r.passed, r.message);
  }

  // 2. Additional specific acceptance criteria tests
  try {
    // Test E1: Comparative Drilldown with PY Available
    const compDrill = getFinancialDrilldown(db, {
      financialYearId: 'fy-2025-26',
      previousFinancialYearId: 'fy-2024-25',
      scope: 'UNIT',
      unitId: 'unit-ma-bakery',
      targetType: 'KPI',
      targetId: 'TOTAL_INCOME',
    });

    const hasValidComparative =
      compDrill.target.hasPY &&
      compDrill.target.reportedAmountPY !== null &&
      compDrill.target.changeAmount !== null;

    add(
      'Test E1 — Comparative CY vs PY Drilldown Integration',
      hasValidComparative,
      `CY Amount (₹${compDrill.target.reportedAmountCY}) vs PY Amount (₹${compDrill.target.reportedAmountPY}), Change: ₹${compDrill.target.changeAmount} (${compDrill.target.changePercent}%).`,
    );
  } catch (err: unknown) {
    add('Test E1 — Comparative CY vs PY Drilldown Integration', false, `Error: ${String(err)}`);
  }

  try {
    // Test E2: Breadcrumb Progression
    const breadcrumbTest = getFinancialDrilldown(db, {
      financialYearId: 'fy-2025-26',
      scope: 'UNIT',
      unitId: 'unit-ma-bakery',
      targetType: 'NOTE',
      targetId: '22',
    });

    const hasCorrectBreadcrumbs =
      breadcrumbTest.breadcrumbs.length >= 2 &&
      breadcrumbTest.breadcrumbs[0].level === 'STATEMENT' &&
      breadcrumbTest.breadcrumbs[1].level === 'NOTE';

    add(
      'Test E2 — Breadcrumb Progression Structure',
      hasCorrectBreadcrumbs,
      `Breadcrumbs correctly follow reporting hierarchy: ${breadcrumbTest.breadcrumbs.map((b) => `[${b.level}: ${b.label}]`).join(' → ')}.`,
    );
  } catch (err: unknown) {
    add('Test E2 — Breadcrumb Progression Structure', false, `Error: ${String(err)}`);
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
  (typeof process !== 'undefined' && (process.argv[1]?.includes('test-drilldown') || process.argv[1]?.includes('test15_9')))
) {
  console.log('====================================================');
  console.log(' Phase 15.9: Drilldown Reporting Module Tests');
  console.log('====================================================');
  const res = runDrilldownReportingTests();
  console.log('====================================================');
  console.log(
    `Summary: ${res.passedTests} / ${res.totalTests} Passed (${res.allPassed ? 'ALL PASSED' : 'FAILURES DETECTED'})`
  );
  console.log('====================================================');
  process.exit(res.allPassed ? 0 : 1);
}
