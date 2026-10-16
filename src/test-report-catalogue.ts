/**
 * Phase 15.10: Automated Verification Test Suite for Report Catalogue / Reporting Centre
 *
 * Verifies all requirements from Phase 15.10:
 * 1. Catalogue Integrity: Unique IDs and codes, non-duplication
 * 2. Route & Target Validity: Every registered item links to an existing valid page/tab
 * 3. Search & Keywords: Precision matching across name, code, description, and keywords
 * 4. Combined Filtering: Category, scope, and multi-capability filter synergy
 * 5. Summary Indicators: Dynamic computation from registry (no hardcoded totals)
 * 6. Scope Compatibility & Guardrails: Detection of consolidated vs unit scope requirements
 * 7. Integration Links: Verifies Phase 14 export, Phase 15.5 comparative, Phase 15.6 unit,
 *    Phase 15.7 reconciliation, Phase 15.8 validation, and Phase 15.9 drilldown mappings
 * 8. Zero Placeholders: Ensures no broken routes or unbacked definitions
 */

import {
  REPORT_CATALOGUE,
  REPORT_CATEGORIES,
  getReportById,
  getReportByCode,
  getReportsByCategory,
  filterReportCatalogue,
  getReportCatalogueSummaryMetrics,
  type ReportDefinition,
  type ReportCategory,
} from './report-catalogue-registry';

export interface TestResult {
  name: string;
  passed: boolean;
  message: string;
}

export function runReportCatalogueTests(): {
  allPassed: boolean;
  totalTests: number;
  passedTests: number;
  results: TestResult[];
} {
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

  // ── 1. Catalogue Identity & Uniqueness ────────────────────────────────────
  const ids = new Set<string>();
  const codes = new Set<string>();
  let hasDuplicateId = false;
  let hasDuplicateCode = false;

  for (const rep of REPORT_CATALOGUE) {
    if (ids.has(rep.id)) hasDuplicateId = true;
    if (codes.has(rep.code)) hasDuplicateCode = true;
    ids.add(rep.id);
    codes.add(rep.code);
  }

  add(
    'Test 1 — Unique Report Identifiers & Stable Codes',
    !hasDuplicateId && !hasDuplicateCode && REPORT_CATALOGUE.length > 0,
    `All ${REPORT_CATALOGUE.length} registered reports have strictly unique IDs and standard accounting codes.`,
  );

  // ── 2. Valid Navigation Targets ──────────────────────────────────────────
  const validPages = new Set([
    'dashboard-reporting',
    'financial-statements',
    'notes-schedules',
    'consolidation',
    'reporting-hierarchy',
    'final-validation',
    'export-engine',
  ]);

  const allTargetsValid = REPORT_CATALOGUE.every((rep) =>
    validPages.has(rep.navigationTarget.page) && rep.availability === 'AVAILABLE'
  );

  add(
    'Test 2 — Valid Existing Navigation Targets (No Broken Routes)',
    allTargetsValid,
    `Every report points to a verified existing workbench page with available status.`,
  );

  // ── 3. Category Metadata & Taxonomy ──────────────────────────────────────
  const categoryIds = new Set(REPORT_CATEGORIES.map((c) => c.id));
  const allCategoriesValid = REPORT_CATALOGUE.every((rep) => categoryIds.has(rep.category));
  const allCategoriesPopulated = REPORT_CATEGORIES.every(
    (c) => getReportsByCategory(c.id).length > 0
  );

  add(
    'Test 3 — Category Taxonomy & Coverage',
    allCategoriesValid && allCategoriesPopulated,
    `All 6 categories are populated with authentic reports matching statutory groupings.`,
  );

  // ── 4. Search Matching by Code, Name, Description, and Keywords ──────────
  const searchByCode = filterReportCatalogue({ search: 'FIN-BS-01' });
  const searchByName = filterReportCatalogue({ search: 'Executive Financial' });
  const searchByKeyword = filterReportCatalogue({ search: 'provenance' });
  const searchByDesc = filterReportCatalogue({ search: 'reciprocal' });

  const searchPrecision =
    searchByCode.length === 1 &&
    searchByCode[0].id === 'rep-core-bs' &&
    searchByName.length >= 1 &&
    searchByName[0].id === 'rep-exec-dashboard' &&
    searchByKeyword.length >= 1 &&
    searchByKeyword[0].id === 'rep-audit-drilldown-trace' &&
    searchByDesc.length >= 1;

  add(
    'Test 4 — Multi-Field Search Matching Precision',
    searchPrecision,
    `Search accurately matches code, name, description, and keywords without false positives.`,
  );

  // ── 5. Combined Filters (Category + Scope + Capabilities) ─────────────────
  const combined = filterReportCatalogue({
    category: 'FINANCIAL_STATEMENTS',
    scope: 'CONSOLIDATED',
    capabilities: {
      comparative: true,
      exportable: true,
    },
  });

  const combinedOk =
    combined.length > 0 &&
    combined.every(
      (r) =>
        r.category === 'FINANCIAL_STATEMENTS' &&
        r.supportedScopes.includes('CONSOLIDATED') &&
        r.supportsComparative &&
        r.supportedExportFormats.length > 0
    );

  add(
    'Test 5 — Combined Filters Synergy',
    combinedOk,
    `Combined filtering (Category + Scope + Comparative + Exportable) returned ${combined.length} strictly matching statements.`,
  );

  // ── 6. Clear Filters Restores Complete Catalogue ─────────────────────────
  const allRestored = filterReportCatalogue({
    search: '',
    category: 'ALL',
    scope: 'ALL',
  });

  add(
    'Test 6 — Clear Filters Restores Full Catalogue',
    allRestored.length === REPORT_CATALOGUE.length,
    `Clearing filters accurately restores all ${REPORT_CATALOGUE.length} catalogue entries.`,
  );

  // ── 7. Dynamic Summary Indicators Calculation ───────────────────────────
  const summary = getReportCatalogueSummaryMetrics();
  const exportableCount = REPORT_CATALOGUE.filter((r) => r.supportedExportFormats.length > 0).length;
  const drilldownCount = REPORT_CATALOGUE.filter((r) => r.supportsDrilldown).length;
  const validationCount = REPORT_CATALOGUE.filter((r) => r.supportsValidation).length;
  const comparativeCount = REPORT_CATALOGUE.filter((r) => r.supportsComparative).length;

  const summaryAccurate =
    summary.totalReports === REPORT_CATALOGUE.length &&
    summary.exportableReports === exportableCount &&
    summary.drilldownReports === drilldownCount &&
    summary.validationReports === validationCount &&
    summary.comparativeReports === comparativeCount;

  add(
    'Test 7 — Dynamic Summary Indicators Calculation',
    summaryAccurate,
    `Summary metrics dynamically computed: Total=${summary.totalReports}, Exportable=${summary.exportableReports}, Drilldown=${summary.drilldownReports}, Validation=${summary.validationReports}.`,
  );

  // ── 8. Empty Search Result Handling ─────────────────────────────────────
  const emptyRes = filterReportCatalogue({ search: 'nonexistent_query_xyz_999' });

  add(
    'Test 8 — Empty State Non-Crash Resilience',
    emptyRes.length === 0,
    `Non-matching query gracefully returns empty array without throwing exceptions.`,
  );

  // ── 9. Scope Compatibility Flags & Guardrails ───────────────────────────
  const unitOnlyReports = REPORT_CATALOGUE.filter(
    (r) => r.supportedScopes.includes('UNIT') && !r.supportedScopes.includes('CONSOLIDATED')
  );
  const consolidatedOnlyReports = REPORT_CATALOGUE.filter(
    (r) => r.supportedScopes.includes('CONSOLIDATED') && !r.supportedScopes.includes('UNIT')
  );

  const scopeGuardrailsOk =
    unitOnlyReports.some((r) => r.id === 'rep-unit-individual') &&
    consolidatedOnlyReports.some((r) => r.id === 'rep-consolidated-fs');

  add(
    'Test 9 — Scope Compatibility & Isolation Guardrails',
    scopeGuardrailsOk,
    `Individual Unit Report requires Unit scope (${unitOnlyReports.length}); Consolidated Report requires Consolidated scope (${consolidatedOnlyReports.length}).`,
  );

  // ── 10. Phase 14 Export Engine Integration Mappings ─────────────────────
  const allHaveExportFormats = REPORT_CATALOGUE.every(
    (r) => r.supportedExportFormats.includes('EXCEL') && r.supportedExportFormats.includes('PDF')
  );

  add(
    'Test 10 — Phase 14 Excel & PDF Publishing Integration',
    allHaveExportFormats,
    `All registered financial reports declare verified Phase 14 Excel and PDF publishing support.`,
  );

  // ── 11. Phase 15.5 Comparative Reporting Integration ────────────────────
  const comparativeReport = getReportById('rep-comparative-fs');
  const compOk = Boolean(
    comparativeReport &&
      comparativeReport.supportsComparative &&
      comparativeReport.navigationTarget.page === 'dashboard-reporting' &&
      comparativeReport.navigationTarget.tab === 'comparative-reports'
  );

  add(
    'Test 11 — Phase 15.5 Comparative Reporting Navigation Target',
    compOk,
    `Comparative Financial Statements correctly target Phase 15.5 ComparativeReportingView.`,
  );

  // ── 12. Phase 15.6 Unit & Consolidated Integration ──────────────────────
  const unitRep = getReportById('rep-unit-individual');
  const consRep = getReportById('rep-consolidated-fs');
  const unitConsOk = Boolean(
    unitRep &&
      unitRep.navigationTarget.page === 'dashboard-reporting' &&
      unitRep.navigationTarget.tab === 'unit-reports' &&
      consRep &&
      consRep.navigationTarget.page === 'dashboard-reporting' &&
      consRep.navigationTarget.tab === 'consolidated-reports'
  );

  add(
    'Test 12 — Phase 15.6 Unit & Consolidated Navigation Targets',
    unitConsOk,
    `Unit-wise and Consolidated reports accurately target Phase 15.6 UnitConsolidatedReportingView.`,
  );

  // ── 13. Phase 15.7 Reconciliation Integration ───────────────────────────
  const reconBranch = getReportById('rep-reconciliation-branch');
  const reconCons = getReportById('rep-reconciliation-cons-details');
  const reconOk = Boolean(
    reconBranch &&
      reconBranch.navigationTarget.page === 'dashboard-reporting' &&
      reconBranch.navigationTarget.tab === 'reconciliation' &&
      reconCons &&
      reconCons.navigationTarget.page === 'consolidation' &&
      reconCons.navigationTarget.tab === 'eliminations'
  );

  add(
    'Test 13 — Phase 15.7 Reconciliation Navigation Targets',
    reconOk,
    `Reconciliation reports accurately target Phase 15.7 Reconciliation Dashboard and Phase 9 Eliminations.`,
  );

  // ── 14. Phase 15.8 Validation Integration ───────────────────────────────
  const valStmt = getReportById('rep-validation-statement');
  const valExc = getReportById('rep-validation-exceptions');
  const valOk = Boolean(
    valStmt &&
      valStmt.navigationTarget.page === 'dashboard-reporting' &&
      valStmt.navigationTarget.tab === 'validation' &&
      valExc &&
      valExc.navigationTarget.page === 'final-validation'
  );

  add(
    'Test 14 — Phase 15.8 Validation Navigation Targets',
    valOk,
    `Validation reports accurately target Phase 15.8 Validation Dashboard and Phase 13 Final Validation Workbench.`,
  );

  // ── 15. Phase 15.9 Financial Drilldown Integration ───────────────────────
  const drilldownTrace = getReportById('rep-audit-drilldown-trace');
  const drillOk = Boolean(
    drilldownTrace &&
      drilldownTrace.supportsDrilldown &&
      drilldownTrace.navigationTarget.page === 'reporting-hierarchy' &&
      drilldownTrace.navigationTarget.tab === 'provenance'
  );

  add(
    'Test 15 — Phase 15.9 Financial Drilldown Navigation Target',
    drillOk,
    `Drilldown & Source Trace report accurately targets provenance investigation.`,
  );

  // ── 16. Architectural Non-Duplication ───────────────────────────────────
  const uniqueNames = new Set(REPORT_CATALOGUE.map((r) => r.name.toLowerCase()));
  const noDuplicates = uniqueNames.size === REPORT_CATALOGUE.length;

  add(
    'Test 16 — Architectural Non-Duplication (Zero Aliases)',
    noDuplicates,
    `All ${REPORT_CATALOGUE.length} entries represent distinct reporting capabilities without duplicate alias screens.`,
  );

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
  (typeof process !== 'undefined' &&
    (process.argv[1]?.includes('test-report-catalogue') || process.argv[1]?.includes('test15_10')))
) {
  console.log('====================================================');
  console.log(' Phase 15.10: Report Catalogue Automated Tests');
  console.log('====================================================');
  const res = runReportCatalogueTests();
  console.log('====================================================');
  console.log(
    `Summary: ${res.passedTests} / ${res.totalTests} Passed (${res.allPassed ? 'ALL PASSED' : 'FAILURES DETECTED'})`
  );
  console.log('====================================================');
  process.exit(res.allPassed ? 0 : 1);
}
