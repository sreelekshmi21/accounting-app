/**
 * Report Catalogue Registry (Phase 15.10)
 *
 * Typed, authoritative central registry defining all available financial and
 * management reports in the application. Acts as the single source of truth for
 * discovery, capability matching, and navigation without duplicating financial
 * calculation or export engines.
 *
 * CRITICAL ARCHITECTURAL RULES:
 * 1. ZERO PLACEHOLDERS: Every registered entry links to a verified, existing report.
 * 2. NO DUPLICATE ENGINES: Orchestrates existing Phase 9-15 screens and engines.
 * 3. SOURCE OF TRUTH: Labels, codes, categories, and capabilities are strictly typed.
 * 4. NO DUPLICATE SCREEN ALIASES: Where multiple labels refer to the same screen,
 *    register only one authoritative entry.
 * 5. NO GENERATED BALANCES STORED: Static metadata only; no calculation results stored.
 */

import type { ExportFormat, ExportReportType } from './electron-api';

export type AppPage =
  | 'reporting-centre'
  | 'dashboard-reporting'
  | 'dashboard'
  | 'trial-balance'
  | 'mapping'
  | 'unmapped-tracker'
  | 'classification'
  | 'regrouping'
  | 'adjustments'
  | 'consolidation'
  | 'reporting-hierarchy'
  | 'fsli-node-mapping'
  | 'notes-schedules'
  | 'financial-statements'
  | 'final-validation'
  | 'export-engine';

export type ReportCategory =
  | 'EXECUTIVE'
  | 'FINANCIAL_STATEMENTS'
  | 'NOTES_SCHEDULES'
  | 'UNIT_CONSOLIDATED'
  | 'RECONCILIATION'
  | 'VALIDATION_AUDIT';

export type ReportScope = 'CONSOLIDATED' | 'UNIT';

export type ReportAvailability = 'AVAILABLE' | 'PLANNED';

export interface ReportCategoryMetadata {
  id: ReportCategory;
  name: string;
  shortLabel: string;
  description: string;
  icon: string;
  displayOrder: number;
}

export interface ReportNavigationTarget {
  page: AppPage;
  tab?: string;
  statementType?: 'BALANCE_SHEET' | 'INCOME_EXPENDITURE';
  exportReportType?: ExportReportType;
  scheduleCode?: string;
}

export interface ReportDefinition {
  id: string;
  code: string;
  name: string;
  description: string;
  category: ReportCategory;
  navigationTarget: ReportNavigationTarget;
  supportedScopes: ReportScope[];
  supportsComparative: boolean;
  supportsDrilldown: boolean;
  supportedExportFormats: ExportFormat[];
  supportsValidation: boolean;
  supportsReconciliation: boolean;
  availability: ReportAvailability;
  requiredContext?: {
    requiresUnit?: boolean;
    requiresConsolidationRun?: boolean;
    requiresBatch?: boolean;
  };
  searchKeywords: string[];
  displayOrder: number;
}

/**
 * Authoritative category definitions
 */
export const REPORT_CATEGORIES: ReportCategoryMetadata[] = [
  {
    id: 'EXECUTIVE',
    name: 'Executive & Management Reports',
    shortLabel: 'Executive',
    description: 'High-level executive financial dashboards, operational KPIs, and health summaries.',
    icon: '📊',
    displayOrder: 1,
  },
  {
    id: 'FINANCIAL_STATEMENTS',
    name: 'Core Financial Statements',
    shortLabel: 'Statements',
    description: 'Statutory Schedule III Balance Sheet, Income & Expenditure, and Comparative Statements.',
    icon: '🏛️',
    displayOrder: 2,
  },
  {
    id: 'NOTES_SCHEDULES',
    name: 'Notes & Schedules',
    shortLabel: 'Notes',
    description: 'Statutory Notes 4 to 33, sub-schedules, and complete audit reporting books.',
    icon: '📑',
    displayOrder: 3,
  },
  {
    id: 'UNIT_CONSOLIDATED',
    name: 'Unit & Consolidated Reports',
    shortLabel: 'Multi-Unit',
    description: 'Individual unit financial statements, multi-unit comparative matrix, and consolidated contributions.',
    icon: '🏢',
    displayOrder: 4,
  },
  {
    id: 'RECONCILIATION',
    name: 'Reconciliation Reports',
    shortLabel: 'Reconciliation',
    description: 'Reciprocal Branch/Division balance reconciliation and inter-unit elimination audits.',
    icon: '⚖️',
    displayOrder: 5,
  },
  {
    id: 'VALIDATION_AUDIT',
    name: 'Validation & Audit Support',
    shortLabel: 'Validation & Audit',
    description: 'Validation gate status, exception diagnostic details, and transaction-level provenance trace.',
    icon: '✅',
    displayOrder: 6,
  },
];

/**
 * Master Report Catalogue (Phase 15.10)
 * All entries verified against real existing implementations in the codebase.
 */
export const REPORT_CATALOGUE: ReportDefinition[] = [
  // ── A. Executive and Management Reports ─────────────────────────────────────
  {
    id: 'rep-exec-dashboard',
    code: 'MGT-EXEC-01',
    name: 'Executive Financial Dashboard',
    description: 'High-level executive financial intelligence, operational KPIs, income vs expenditure comparison, and balance sheet health.',
    category: 'EXECUTIVE',
    navigationTarget: { page: 'dashboard-reporting', tab: 'dashboard' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: false,
    availability: 'AVAILABLE',
    searchKeywords: ['executive', 'kpi', 'dashboard', 'overview', 'surplus', 'assets', 'management', 'trends', 'phase 15.2'],
    displayOrder: 1,
  },
  {
    id: 'rep-ie-dashboard',
    code: 'MGT-IE-01',
    name: 'Income & Expenditure Dashboard',
    description: 'Schedule III Income & Expenditure presentation with category breakdowns, operational income/expense analysis, and line-item drilldown.',
    category: 'EXECUTIVE',
    navigationTarget: { page: 'dashboard-reporting', tab: 'financial-statements', statementType: 'INCOME_EXPENDITURE' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['income', 'expenditure', 'revenue', 'expense', 'profit', 'surplus', 'pnl', 'dashboard', 'operational', 'phase 15.3'],
    displayOrder: 2,
  },
  {
    id: 'rep-bs-dashboard',
    code: 'MGT-BS-01',
    name: 'Balance Sheet Dashboard',
    description: 'Schedule III compliant Balance Sheet presentation with Corpus, Reserves, Loans, Assets, and real-time statement balancing checks.',
    category: 'EXECUTIVE',
    navigationTarget: { page: 'dashboard-reporting', tab: 'financial-statements', statementType: 'BALANCE_SHEET' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['balance sheet', 'assets', 'liabilities', 'corpus', 'reserves', 'funds', 'capital', 'dashboard', 'phase 15.4'],
    displayOrder: 3,
  },

  // ── B. Core Financial Statements ───────────────────────────────────────────
  {
    id: 'rep-core-bs',
    code: 'FIN-BS-01',
    name: 'Balance Sheet (Core Statement)',
    description: 'Authoritative Schedule III Balance Sheet statement generated by the Phase 12 engine with full schedule lineage and difference monitoring.',
    category: 'FINANCIAL_STATEMENTS',
    navigationTarget: { page: 'financial-statements', tab: 'BALANCE_SHEET' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['balance sheet', 'statutory', 'financial statement', 'phase 12', 'equities', 'liabilities', 'assets', 'corpus'],
    displayOrder: 4,
  },
  {
    id: 'rep-core-ie',
    code: 'FIN-IE-01',
    name: 'Income & Expenditure Statement (Core Statement)',
    description: 'Authoritative Schedule III Income & Expenditure statement with operational income, expenditures, and net surplus/deficit.',
    category: 'FINANCIAL_STATEMENTS',
    navigationTarget: { page: 'financial-statements', tab: 'INCOME_EXPENDITURE' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['income', 'expenditure', 'statement', 'statutory', 'phase 12', 'surplus', 'deficit', 'pnl'],
    displayOrder: 5,
  },
  {
    id: 'rep-comparative-fs',
    code: 'FIN-CMP-01',
    name: 'Comparative Financial Statements',
    description: 'Multi-period financial statements comparing Current Year (CY) vs Previous Year (PY) with absolute variance (₹) and percentage shift.',
    category: 'FINANCIAL_STATEMENTS',
    navigationTarget: { page: 'dashboard-reporting', tab: 'comparative-reports' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['comparative', 'cy', 'py', 'variance', 'prior year', 'growth', 'shifts', 'phase 15.5'],
    displayOrder: 6,
  },

  // ── C. Notes and Schedules ─────────────────────────────────────────────────
  {
    id: 'rep-notes-accounts',
    code: 'NOTE-ACT-01',
    name: 'Notes to Accounts',
    description: 'Comprehensive interactive schedules covering Notes 4 to 33 with contributing ledger lines, CY/PY amounts, and drilldown.',
    category: 'NOTES_SCHEDULES',
    navigationTarget: { page: 'notes-schedules' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: false,
    supportsReconciliation: false,
    availability: 'AVAILABLE',
    searchKeywords: ['notes', 'schedules', 'notes 4-33', 'corpus', 'fixed assets', 'receivables', 'expenses', 'breakdown'],
    displayOrder: 7,
  },
  {
    id: 'rep-schedule-individual',
    code: 'NOTE-SCH-01',
    name: 'Individual Schedule / Note Report',
    description: 'Detailed breakdown of reporting schedules, sub-schedules, and hierarchy node groupings linked to Notes 4–33.',
    category: 'NOTES_SCHEDULES',
    navigationTarget: { page: 'reporting-hierarchy', tab: 'schedules' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: false,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: false,
    supportsReconciliation: false,
    availability: 'AVAILABLE',
    searchKeywords: ['schedule', 'note', 'sub-schedule', 'hierarchy', 'fsli node', 'breakdown', 'phase 11'],
    displayOrder: 8,
  },
  {
    id: 'rep-notes-complete',
    code: 'NOTE-ALL-01',
    name: 'Complete Notes and Schedules Report',
    description: 'Full compilation of Notes 4 through 33 published in standardized format for audit presentation and regulatory filing.',
    category: 'NOTES_SCHEDULES',
    navigationTarget: { page: 'export-engine', exportReportType: 'NOTES' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: false,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: false,
    availability: 'AVAILABLE',
    searchKeywords: ['complete notes', 'schedule pack', 'export', 'audit book', 'notes 4-33', 'pdf pack', 'phase 14'],
    displayOrder: 9,
  },

  // ── D. Unit and Consolidated Reports ───────────────────────────────────────
  {
    id: 'rep-unit-individual',
    code: 'UNIT-REP-01',
    name: 'Individual Unit Financial Report',
    description: 'Isolated financial statements and performance metrics for a single designated operating unit or branch.',
    category: 'UNIT_CONSOLIDATED',
    navigationTarget: { page: 'dashboard-reporting', tab: 'unit-reports' },
    supportedScopes: ['UNIT'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    requiredContext: { requiresUnit: true },
    searchKeywords: ['unit', 'branch', 'individual unit', 'branch report', 'division', 'unit pnl', 'phase 15.6'],
    displayOrder: 10,
  },
  {
    id: 'rep-unit-comparative',
    code: 'UNIT-CMP-01',
    name: 'Unit-wise Comparative Report',
    description: 'Side-by-side multi-unit comparison table showing Income, Expenditure, Surplus, Assets, and Liabilities across all operating units.',
    category: 'UNIT_CONSOLIDATED',
    navigationTarget: { page: 'dashboard-reporting', tab: 'unit-reports' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: false,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['multi-unit', 'unit comparison', 'cross-unit', 'all branches', 'benchmarking', 'side-by-side', 'phase 15.6'],
    displayOrder: 11,
  },
  {
    id: 'rep-consolidated-fs',
    code: 'CONS-FS-01',
    name: 'Consolidated Financial Statements',
    description: 'Organization-wide consolidated statements integrating all operating units with interbranch reciprocal balances eliminated.',
    category: 'UNIT_CONSOLIDATED',
    navigationTarget: { page: 'dashboard-reporting', tab: 'consolidated-reports' },
    supportedScopes: ['CONSOLIDATED'],
    supportsComparative: true,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['consolidated', 'organization', 'elimination', 'all units', 'head office', 'consolidation run', 'phase 9', 'phase 15.6'],
    displayOrder: 12,
  },
  {
    id: 'rep-consolidated-contrib',
    code: 'CONS-CTR-01',
    name: 'Consolidated Unit Contribution Report',
    description: 'Analysis of individual unit contributions to total consolidated revenue, expenditures, surplus, and net asset position.',
    category: 'UNIT_CONSOLIDATED',
    navigationTarget: { page: 'dashboard-reporting', tab: 'consolidated-reports' },
    supportedScopes: ['CONSOLIDATED'],
    supportsComparative: true,
    supportsDrilldown: false,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['contribution', 'unit share', 'percentage of total', 'consolidation breakdown', 'matrix', 'phase 15.6'],
    displayOrder: 13,
  },

  // ── E. Reconciliation Reports ──────────────────────────────────────────────
  {
    id: 'rep-reconciliation-branch',
    code: 'REC-BRN-01',
    name: 'Branch/Division Reconciliation Report',
    description: 'Authoritative reconciliation of reciprocal Branch/Division accounts, Santhigiri Head Office accounts, and inter-unit elimination status.',
    category: 'RECONCILIATION',
    navigationTarget: { page: 'dashboard-reporting', tab: 'reconciliation' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: false,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['branch', 'division', 'reconciliation', 'reciprocal', 'interbranch', 'elimination', 'head office', 'difference', 'phase 15.7'],
    displayOrder: 14,
  },
  {
    id: 'rep-reconciliation-cons-details',
    code: 'REC-CON-01',
    name: 'Consolidation Reconciliation Details',
    description: 'Comprehensive ledger-level inter-unit elimination schedules and audit trail from the Phase 9 Consolidation Workbench.',
    category: 'RECONCILIATION',
    navigationTarget: { page: 'consolidation', tab: 'eliminations' },
    supportedScopes: ['CONSOLIDATED'],
    supportsComparative: false,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['consolidation audit', 'eliminations', 'inter-unit balance', 'trial balance consolidation', 'audit trail', 'phase 9'],
    displayOrder: 15,
  },

  // ── F. Validation and Audit Support ────────────────────────────────────────
  {
    id: 'rep-validation-statement',
    code: 'VAL-STA-01',
    name: 'Financial Statement Validation Report',
    description: 'Centralized evaluation of Phase 13 validation gates (Trial Balance, Mappings, Balances, Schedules, Consolidations) with gate status.',
    category: 'VALIDATION_AUDIT',
    navigationTarget: { page: 'dashboard-reporting', tab: 'validation' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: true,
    supportsDrilldown: false,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['validation', 'integrity', 'gate', 'audit', 'checks', 'errors', 'warnings', 'phase 15.8'],
    displayOrder: 16,
  },
  {
    id: 'rep-validation-exceptions',
    code: 'VAL-EXC-01',
    name: 'Validation Exception Details',
    description: 'Detailed rule-by-rule exception listings with severity categorizations (PASS, WARNING, ERROR, BLOCKED) and resolution lineage.',
    category: 'VALIDATION_AUDIT',
    navigationTarget: { page: 'final-validation' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: false,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: true,
    supportsReconciliation: true,
    availability: 'AVAILABLE',
    searchKeywords: ['exceptions', 'errors', 'warnings', 'rule violations', 'lineage', 'phase 13 workbench'],
    displayOrder: 17,
  },
  {
    id: 'rep-audit-drilldown-trace',
    code: 'AUD-TRC-01',
    name: 'Drilldown / Source Trace Report',
    description: 'Multi-tier provenance audit trace following financial numbers from Schedule III statements to Notes, FSLIs, and original Tally ledger transactions.',
    category: 'VALIDATION_AUDIT',
    navigationTarget: { page: 'reporting-hierarchy', tab: 'provenance' },
    supportedScopes: ['CONSOLIDATED', 'UNIT'],
    supportsComparative: false,
    supportsDrilldown: true,
    supportedExportFormats: ['EXCEL', 'PDF'],
    supportsValidation: false,
    supportsReconciliation: false,
    availability: 'AVAILABLE',
    searchKeywords: ['drilldown', 'provenance', 'audit trail', 'trace', 'transaction', 'voucher', 'tally', 'source', 'phase 15.9'],
    displayOrder: 18,
  },
];

/**
 * Retrieves a report definition by its unique identifier.
 */
export function getReportById(id: string): ReportDefinition | undefined {
  return REPORT_CATALOGUE.find((r) => r.id === id);
}

/**
 * Retrieves a report definition by its unique report code.
 */
export function getReportByCode(code: string): ReportDefinition | undefined {
  return REPORT_CATALOGUE.find((r) => r.code.toUpperCase() === code.toUpperCase());
}

/**
 * Retrieves all reports belonging to a specific category, ordered by displayOrder.
 */
export function getReportsByCategory(category: ReportCategory): ReportDefinition[] {
  return REPORT_CATALOGUE.filter((r) => r.category === category).sort((a, b) => a.displayOrder - b.displayOrder);
}

export interface ReportFilterOptions {
  search?: string;
  category?: ReportCategory | 'ALL';
  scope?: ReportScope | 'ALL';
  capabilities?: {
    comparative?: boolean;
    drilldown?: boolean;
    exportable?: boolean;
    validation?: boolean;
    reconciliation?: boolean;
  };
}

/**
 * Combined filtering function matching search query, category, scope, and capabilities.
 */
export function filterReportCatalogue(options: ReportFilterOptions): ReportDefinition[] {
  const { search, category, scope, capabilities } = options;
  const q = search?.trim().toLowerCase();

  return REPORT_CATALOGUE.filter((rep) => {
    // 1. Category Filter
    if (category && category !== 'ALL' && rep.category !== category) {
      return false;
    }

    // 2. Scope Filter
    if (scope && scope !== 'ALL' && !rep.supportedScopes.includes(scope)) {
      return false;
    }

    // 3. Capabilities Filter (AND logic for active capability checkboxes)
    if (capabilities) {
      if (capabilities.comparative && !rep.supportsComparative) return false;
      if (capabilities.drilldown && !rep.supportsDrilldown) return false;
      if (capabilities.exportable && rep.supportedExportFormats.length === 0) return false;
      if (capabilities.validation && !rep.supportsValidation) return false;
      if (capabilities.reconciliation && !rep.supportsReconciliation) return false;
    }

    // 4. Search Query Filter (Matches Name, Code, Description, Keywords)
    if (q) {
      const matchName = rep.name.toLowerCase().includes(q);
      const matchCode = rep.code.toLowerCase().includes(q);
      const matchDesc = rep.description.toLowerCase().includes(q);
      const matchKeywords = rep.searchKeywords.some((k) => k.toLowerCase().includes(q));

      if (!matchName && !matchCode && !matchDesc && !matchKeywords) {
        return false;
      }
    }

    return true;
  }).sort((a, b) => a.displayOrder - b.displayOrder);
}

/**
 * Summary indicators calculated dynamically from the actual registered report catalogue.
 * No hardcoded totals.
 */
export function getReportCatalogueSummaryMetrics(): {
  totalReports: number;
  exportableReports: number;
  drilldownReports: number;
  validationReports: number;
  comparativeReports: number;
  reconciliationReports: number;
} {
  return {
    totalReports: REPORT_CATALOGUE.length,
    exportableReports: REPORT_CATALOGUE.filter((r) => r.supportedExportFormats.length > 0).length,
    drilldownReports: REPORT_CATALOGUE.filter((r) => r.supportsDrilldown).length,
    validationReports: REPORT_CATALOGUE.filter((r) => r.supportsValidation).length,
    comparativeReports: REPORT_CATALOGUE.filter((r) => r.supportsComparative).length,
    reconciliationReports: REPORT_CATALOGUE.filter((r) => r.supportsReconciliation).length,
  };
}
