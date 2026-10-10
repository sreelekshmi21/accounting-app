import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useReportingContext } from '../../context/ReportingContext';
import DashboardCard from './DashboardCard';
import LoadingState from './LoadingState';
import ErrorState from './ErrorState';
import EmptyState from './EmptyState';
import type {
  ValidationDashboardData,
  FinalValidationResult,
  FinalValidationCategoryGroup,
} from '../../../electron-api';

interface ValidationDashboardProps {
  onNavigateToConsolidation?: () => void;
  onNavigateToFinancialStatementsWorkbench?: () => void;
  onNavigateToExport?: () => void;
  onNavigateToNotes?: () => void;
}

export default function ValidationDashboard({
  onNavigateToConsolidation,
  onNavigateToFinancialStatementsWorkbench,
  onNavigateToExport,
  onNavigateToNotes,
}: ValidationDashboardProps) {
  const {
    financialYearId,
    financialYearLabel,
    scope,
    unitId,
    unitName,
    consolidationRunId,
  } = useReportingContext();

  const [data, setData] = useState<ValidationDashboardData | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'CATEGORY' | 'TABLE'>('CATEGORY');

  // Collapsible category groups in CATEGORY view
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

  // Inspection Drawer
  const [selectedResult, setSelectedResult] = useState<FinalValidationResult | null>(null);

  // Automated Verification Test Suite State
  const [runningTests, setRunningTests] = useState<boolean>(false);
  const [testResults, setTestResults] = useState<{
    allPassed: boolean;
    totalTests: number;
    passedTests: number;
    results: Array<{ name: string; passed: boolean; message: string }>;
  } | null>(null);
  const [showTests, setShowTests] = useState<boolean>(false);

  // Currency Formatter helper
  const formatCurrency = (val: number | null | undefined, placeholder = '—') => {
    if (val === null || val === undefined) return placeholder;
    if (val === 0) return '₹ 0.00';
    const formatted = Math.abs(val).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return val < 0 ? `(₹ ${formatted})` : `₹ ${formatted}`;
  };

  // Fetch Validation dashboard data via IPC
  const fetchData = useCallback(async () => {
    if (!financialYearId) {
      setData(null);
      return;
    }
    try {
      setLoading(true);
      setError(null);

      if (window.electronAPI?.getValidationDashboardData) {
        const res = await window.electronAPI.getValidationDashboardData(financialYearId, {
          scope,
          unitId: scope === 'UNIT' ? unitId : undefined,
          consolidationRunId: scope === 'CONSOLIDATED' ? consolidationRunId : undefined,
          statusFilter: statusFilter !== 'ALL' ? statusFilter : undefined,
          moduleFilter: moduleFilter !== 'ALL' ? moduleFilter : undefined,
          searchQuery: searchQuery.trim() || undefined,
        });
        setData(res);
      }
    } catch (err: unknown) {
      console.error('Failed to load Validation dashboard data:', err);
      setError((err as { message?: string })?.message || 'Failed to load validation dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [financialYearId, scope, unitId, consolidationRunId, statusFilter, moduleFilter, searchQuery]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Run Phase 15.8 Automated Verification Tests
  const handleRunTests = async () => {
    try {
      setRunningTests(true);
      if (window.electronAPI?.runValidationDashboardTests) {
        const res = await window.electronAPI.runValidationDashboardTests();
        setTestResults(res);
        setShowTests(true);
      }
    } catch (err: unknown) {
      console.error('Failed to execute automated verification suite:', err);
      alert('Verification suite error: ' + ((err as { message?: string })?.message || String(err)));
    } finally {
      setRunningTests(false);
    }
  };

  // Toggle Category accordion
  const toggleCategoryCollapse = (category: string) => {
    setCollapsedCategories((prev) => ({
      ...prev,
      [category]: !prev[category],
    }));
  };

  // Gate & Severity configuration
  const GATE_CONFIG: Record<
    string,
    { label: string; bg: string; border: string; text: string; dot: string; icon: string }
  > = {
    PASS: {
      label: 'GATE PASSED',
      bg: 'bg-emerald-950/80',
      border: 'border-emerald-700/60',
      text: 'text-emerald-300',
      dot: 'bg-emerald-400',
      icon: '✓',
    },
    WARNING: {
      label: 'WARNINGS REPORTED',
      bg: 'bg-amber-950/80',
      border: 'border-amber-700/60',
      text: 'text-amber-300',
      dot: 'bg-amber-400',
      icon: '⚠',
    },
    ERROR: {
      label: 'GATE BLOCKED (ERRORS)',
      bg: 'bg-rose-950/80',
      border: 'border-rose-700/60',
      text: 'text-rose-300',
      dot: 'bg-rose-400',
      icon: '✕',
    },
    BLOCKED: {
      label: 'PIPELINE BLOCKED',
      bg: 'bg-purple-950/80',
      border: 'border-purple-700/60',
      text: 'text-purple-300',
      dot: 'bg-purple-400',
      icon: '⛔',
    },
    NOT_RUN: {
      label: 'CHECKS NOT RUN',
      bg: 'bg-slate-900',
      border: 'border-slate-800',
      text: 'text-slate-400',
      dot: 'bg-slate-500',
      icon: '—',
    },
  };

  const getSeverityBadge = (sev: string) => {
    switch (sev?.toUpperCase()) {
      case 'PASS':
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-800/60 flex items-center gap-1">
            <span>✓</span>
            <span>PASS</span>
          </span>
        );
      case 'WARNING':
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-950/90 text-amber-300 border border-amber-800/60 flex items-center gap-1">
            <span>⚠</span>
            <span>WARN</span>
          </span>
        );
      case 'ERROR':
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-950/90 text-rose-300 border border-rose-800/60 flex items-center gap-1">
            <span>✕</span>
            <span>ERROR</span>
          </span>
        );
      case 'BLOCKED':
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-purple-950/90 text-purple-300 border border-purple-800/60 flex items-center gap-1">
            <span>⛔</span>
            <span>BLOCKED</span>
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
            {sev || 'INFO'}
          </span>
        );
    }
  };

  // Filtered Results for Grouped Category view
  const categoryGroupsFiltered = useMemo(() => {
    if (!data?.categoryGroups) return [];
    if (statusFilter === 'ALL' && moduleFilter === 'ALL' && !searchQuery.trim()) {
      return data.categoryGroups;
    }

    const currentResultIds = new Set((data.results || []).map((r) => r.validation_id));

    return data.categoryGroups
      .map((grp) => {
        const filteredGroupResults = grp.results.filter((r) => currentResultIds.has(r.validation_id));
        return {
          ...grp,
          results: filteredGroupResults,
        };
      })
      .filter((grp) => grp.results.length > 0);
  }, [data, statusFilter, moduleFilter, searchQuery]);

  if (loading && !data) {
    return <LoadingState message="Running Phase 13 validation audits and compiling integrity checks..." />;
  }

  if (error && !data) {
    return (
      <ErrorState
        title="Validation Dashboard Error"
        message={error}
        onRetry={fetchData}
      />
    );
  }

  if (!data || !data.hasData) {
    return (
      <EmptyState
        title="No Validation Results Available"
        message={
          data?.gateEvaluation?.reason ||
          'No validation data found for the selected Financial Year. Import trial balances or configure financial years to run validation.'
        }
        actionLabel="Run Integrity Checks"
        onAction={fetchData}
      />
    );
  }

  const overallGate = data.overallGate || 'NOT_RUN';
  const gateInfo = GATE_CONFIG[overallGate] || GATE_CONFIG.NOT_RUN;
  const canExport = Boolean(data.gateEvaluation?.canExport);

  return (
    <div className="space-y-6">
      {/* ── Page Header & Context Summary ── */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-teal-950/80 border border-teal-700/60 flex items-center justify-center text-2xl shadow-inner">
              🛡️
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h1 className="text-xl font-extrabold text-white tracking-tight">
                  Validation & Financial Integrity Dashboard
                </h1>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full font-bold bg-teal-950 text-teal-300 border border-teal-800/60">
                  Phase 15.8
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                  Phase 13 Engine
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full font-semibold bg-indigo-950 text-indigo-300 border border-indigo-800/60">
                  Phase 14 Gate
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Authoritative compliance gate, cross-statement arithmetic audits, and export readiness control
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowTests(!showTests)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all flex items-center gap-1.5 shadow-sm"
              title="Toggle Automated Verification Tests"
            >
              <span>🧪</span>
              <span>{showTests ? 'Hide Tests' : 'Verify Phase 15.8'}</span>
            </button>

            {onNavigateToConsolidation && (
              <button
                onClick={onNavigateToConsolidation}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all flex items-center gap-1.5 shadow-sm"
                title="Open Phase 9 Consolidation Workbench"
              >
                <span>🌐</span>
                <span>Consolidation →</span>
              </button>
            )}

            {onNavigateToFinancialStatementsWorkbench && (
              <button
                onClick={onNavigateToFinancialStatementsWorkbench}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all flex items-center gap-1.5 shadow-sm"
                title="Open Financial Statements Workbench"
              >
                <span>📊</span>
                <span>Statements →</span>
              </button>
            )}

            {onNavigateToNotes && (
              <button
                onClick={onNavigateToNotes}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all flex items-center gap-1.5 shadow-sm"
                title="Open Notes Master"
              >
                <span>📑</span>
                <span>Notes →</span>
              </button>
            )}

            {onNavigateToExport && (
              <button
                onClick={onNavigateToExport}
                className={`px-3.5 py-1.5 text-xs font-bold rounded-lg transition-all shadow-sm flex items-center gap-1.5 ${
                  canExport
                    ? 'bg-teal-700 hover:bg-teal-600 text-white'
                    : 'bg-rose-900/60 hover:bg-rose-900 text-rose-200 border border-rose-800/80'
                }`}
                title={canExport ? 'Proceed to Phase 14 Export' : 'Export Blocked by Gate'}
              >
                <span>📥</span>
                <span>{canExport ? 'Publish / Export →' : 'Export Gate Locked →'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Reporting Context Badges */}
        <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Context:</span>
            <span className="bg-slate-950/80 text-slate-200 px-2.5 py-1 rounded-md border border-slate-800 font-mono font-medium">
              FY {data.financialYearLabel}
            </span>
            <span
              className={`px-2.5 py-1 rounded-md border font-semibold ${
                scope === 'UNIT'
                  ? 'bg-amber-950/60 text-amber-300 border-amber-800/60'
                  : 'bg-teal-950/60 text-teal-300 border-teal-800/60'
              }`}
            >
              {scope === 'UNIT' ? `Unit: ${data.unitName || unitName || 'Selected Unit'}` : 'Consolidated: All Units'}
            </span>
            {data.consolidationRunNumber && (
              <span className="bg-slate-950/80 text-teal-300 px-2.5 py-1 rounded-md border border-slate-800 font-mono text-[11px]">
                Batch: {data.consolidationRunNumber}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Overall Gate Badge */}
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border ${gateInfo.bg} ${gateInfo.border} ${gateInfo.text}`}
            >
              <span className={`w-2 h-2 rounded-full ${gateInfo.dot} animate-pulse`}></span>
              <span>{gateInfo.icon}</span>
              <span>{gateInfo.label}</span>
            </div>

            {/* Export Readiness Status */}
            <div
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold border ${
                canExport
                  ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
                  : 'bg-rose-950/80 text-rose-300 border-rose-800/60'
              }`}
            >
              <span>{canExport ? '🔓' : '🔒'}</span>
              <span>{canExport ? 'Export Allowed' : 'Export Blocked'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Phase 13 & 14 Policy Guidance Banner ── */}
      <div
        className={`rounded-xl p-4 flex items-start gap-3 border shadow-sm ${
          canExport
            ? 'bg-teal-950/40 border-teal-800/50 text-teal-300/90'
            : 'bg-rose-950/30 border-rose-800/50 text-rose-300/90'
        }`}
      >
        <span className="text-xl mt-0.5">{canExport ? '🛡️' : '⚠️'}</span>
        <div className="text-xs space-y-1">
          <p className="font-bold text-white">
            Phase 13 Final Validation & Phase 14 Export Gating Rules:
          </p>
          <p className="leading-relaxed">
            {canExport ? (
              <>
                All statutory validation requirements and statement integrity gates are satisfied. Official financial
                statements, Notes, and consolidated reporting packs are cleared for Phase 14 export publishing.
              </>
            ) : (
              <>
                <strong className="text-rose-200">Export Blocked:</strong>{' '}
                {data.gateEvaluation?.reason ||
                  'Critical errors or pipeline blockers exist. Per Phase 14 policy, export to statutory PDF or Excel is strictly locked until all blocking discrepancies are resolved.'}
              </>
            )}
          </p>
          {data.gateEvaluation?.warningNotices && data.gateEvaluation.warningNotices.length > 0 && (
            <div className="mt-2 pt-2 border-t border-slate-700/50 space-y-0.5 text-[11px] text-amber-300">
              {data.gateEvaluation.warningNotices.map((notice, idx) => (
                <div key={idx} className="flex items-center gap-1.5">
                  <span>•</span>
                  <span>{notice}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Automated Verification Tests Panel (Collapsible) ── */}
      {showTests && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-lg">🧪</span>
              <h2 className="text-sm font-bold text-white">
                Phase 15.8 Automated Verification Test Suite
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handleRunTests}
                disabled={runningTests}
                className="px-3 py-1 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-all"
              >
                {runningTests ? 'Running Suite...' : 'Run Verification Tests'}
              </button>
              <button
                onClick={() => setShowTests(false)}
                className="text-slate-400 hover:text-slate-200 text-xs"
              >
                ✕ Close
              </button>
            </div>
          </div>

          {testResults && (
            <div className="space-y-3">
              <div
                className={`p-3 rounded-xl border flex items-center justify-between text-xs font-bold ${
                  testResults.allPassed
                    ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-300'
                    : 'bg-rose-950/60 border-rose-800/80 text-rose-300'
                }`}
              >
                <span>
                  Result: {testResults.passedTests} / {testResults.totalTests} Tests Passed
                </span>
                <span className="px-2 py-0.5 rounded text-[11px] font-mono bg-black/40">
                  {testResults.allPassed ? 'ALL VERIFICATIONS PASSED ✓' : 'DISCREPANCIES DETECTED ✕'}
                </span>
              </div>

              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {testResults.results.map((t, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-200">{t.name}</div>
                      <div className="text-[11px] text-slate-400">{t.message}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                        t.passed
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                          : 'bg-rose-950 text-rose-300 border border-rose-800/60'
                      }`}
                    >
                      {t.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── KPI Summary Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* KPI 1: Overall Gate */}
        <DashboardCard
          title="Overall Validation Gate"
          subtitle="Phase 13 statutory decision"
        >
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full ${gateInfo.dot}`}></span>
              <span className={`text-xl font-extrabold font-mono tracking-tight ${gateInfo.text}`}>
                {overallGate}
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              {data.kpiSummary.totalChecks} total checks executed
            </p>
          </div>
        </DashboardCard>

        {/* KPI 2: Passed Checks */}
        <DashboardCard
          title="Checks Passed"
          subtitle="Clean audits without issues"
        >
          <div className="space-y-1">
            <div className="text-2xl font-black text-emerald-400 font-mono">
              {data.kpiSummary.passed}
            </div>
            <p className="text-[11px] text-slate-400">
              {data.kpiSummary.totalChecks > 0
                ? `${Math.round((data.kpiSummary.passed / data.kpiSummary.totalChecks) * 100)}% compliance rate`
                : 'No checks recorded'}
            </p>
          </div>
        </DashboardCard>

        {/* KPI 3: Warnings */}
        <DashboardCard
          title="Warnings (Non-blocking)"
          subtitle="Soft variance & optional items"
        >
          <div className="space-y-1">
            <div className="text-2xl font-black text-amber-400 font-mono">
              {data.kpiSummary.warnings}
            </div>
            <p className="text-[11px] text-slate-400">
              {data.kpiSummary.warnings > 0 ? 'Requires financial review' : 'No warnings identified'}
            </p>
          </div>
        </DashboardCard>

        {/* KPI 4: Errors & Blockers */}
        <DashboardCard
          title="Critical Errors / Blockers"
          subtitle="Export-blocking discrepancies"
        >
          <div className="space-y-1">
            <div
              className={`text-2xl font-black font-mono ${
                data.kpiSummary.criticalIssuesCount > 0 ? 'text-rose-400' : 'text-slate-300'
              }`}
            >
              {data.kpiSummary.criticalIssuesCount}
            </div>
            <p className="text-[11px] text-slate-400">
              {data.kpiSummary.errors} errors, {data.kpiSummary.blocked} blocked checks
            </p>
          </div>
        </DashboardCard>

        {/* KPI 5: Export Clearance */}
        <DashboardCard
          title="Phase 14 Export Clearance"
          subtitle="Publishing authorization"
        >
          <div className="space-y-1">
            <div
              className={`text-lg font-bold flex items-center gap-1.5 ${
                canExport ? 'text-teal-300' : 'text-rose-300'
              }`}
            >
              <span>{canExport ? '✓ AUTHORIZED' : '✕ LOCKED'}</span>
            </div>
            <p className="text-[11px] text-slate-400">
              {canExport ? 'Ready for Schedule III export' : 'Resolve critical items first'}
            </p>
          </div>
        </DashboardCard>
      </div>

      {/* ── Filters, Search & View Controls Bar ── */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          {/* Status Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-300">
            <span className="text-slate-400 font-medium">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-teal-500 font-semibold"
            >
              <option value="ALL">All Statuses ({data.summary.totalChecks})</option>
              <option value="PASS">Pass ({data.summary.passed})</option>
              <option value="WARNING">Warning ({data.summary.warnings})</option>
              <option value="ERROR">Error ({data.summary.errors})</option>
              <option value="BLOCKED">Blocked ({data.summary.blocked})</option>
            </select>
          </div>

          {/* Module Filter */}
          <div className="flex items-center gap-1.5 text-xs text-slate-300">
            <span className="text-slate-400 font-medium">Module / Area:</span>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-teal-500"
            >
              <option value="ALL">All Modules / Areas</option>
              {data.availableModules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>
          </div>

          {/* Search Query */}
          <div className="relative">
            <input
              type="text"
              placeholder="Search check ID, ledger, description..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-slate-200 text-xs rounded-lg pl-8 pr-3 py-1.5 w-64 focus:outline-none focus:border-teal-500"
            />
            <span className="absolute left-2.5 top-1.5 text-slate-500 text-xs">🔍</span>
          </div>

          {(statusFilter !== 'ALL' || moduleFilter !== 'ALL' || searchQuery.trim()) && (
            <button
              onClick={() => {
                setStatusFilter('ALL');
                setModuleFilter('ALL');
                setSearchQuery('');
              }}
              className="text-xs text-teal-400 hover:text-teal-300 underline font-medium"
            >
              Clear Filters
            </button>
          )}
        </div>

        {/* View Mode Toggle */}
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 text-xs font-semibold">
          <button
            onClick={() => setViewMode('CATEGORY')}
            className={`px-3 py-1 rounded-md transition-all flex items-center gap-1.5 ${
              viewMode === 'CATEGORY'
                ? 'bg-teal-900/60 text-teal-300 border border-teal-700/60 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>📁</span>
            <span>Category View</span>
          </button>
          <button
            onClick={() => setViewMode('TABLE')}
            className={`px-3 py-1 rounded-md transition-all flex items-center gap-1.5 ${
              viewMode === 'TABLE'
                ? 'bg-teal-900/60 text-teal-300 border border-teal-700/60 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>📑</span>
            <span>All Checks Table</span>
          </button>
        </div>
      </div>

      {/* ── Main View Content ── */}
      {viewMode === 'CATEGORY' ? (
        /* ── Category Accordion View ── */
        <div className="space-y-4">
          {categoryGroupsFiltered.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-8 text-center text-slate-400 text-xs">
              No validation checks match the selected filter criteria.
            </div>
          ) : (
            categoryGroupsFiltered.map((group) => {
              const isCollapsed = Boolean(collapsedCategories[group.category]);
              const groupHasErrors = group.summary.errors > 0 || group.summary.blocked > 0;
              const groupHasWarnings = group.summary.warnings > 0;

              return (
                <div
                  key={group.category}
                  className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm"
                >
                  {/* Category Header */}
                  <div
                    onClick={() => toggleCategoryCollapse(group.category)}
                    className="p-4 bg-slate-950/60 border-b border-slate-800/80 flex items-center justify-between cursor-pointer hover:bg-slate-800/30 transition-all select-none"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-base text-slate-400">
                        {isCollapsed ? '▶' : '▼'}
                      </span>
                      <div>
                        <h2 className="text-sm font-bold text-white flex items-center gap-2">
                          <span>{group.title}</span>
                          <span className="text-[11px] font-mono font-normal text-slate-400">
                            ({group.results.length} checks)
                          </span>
                        </h2>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1.5 text-xs font-mono">
                        <span className="text-emerald-400 font-bold">{group.summary.passed} pass</span>
                        {group.summary.warnings > 0 && (
                          <span className="text-amber-400 font-bold">· {group.summary.warnings} warn</span>
                        )}
                        {group.summary.errors > 0 && (
                          <span className="text-rose-400 font-bold">· {group.summary.errors} error</span>
                        )}
                        {group.summary.blocked > 0 && (
                          <span className="text-purple-400 font-bold">· {group.summary.blocked} blocked</span>
                        )}
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded text-[11px] font-bold border ${
                          groupHasErrors
                            ? 'bg-rose-950/80 text-rose-300 border-rose-800/60'
                            : groupHasWarnings
                            ? 'bg-amber-950/80 text-amber-300 border-amber-800/60'
                            : 'bg-emerald-950/80 text-emerald-300 border-emerald-800/60'
                        }`}
                      >
                        {groupHasErrors ? 'DISCREPANCY' : groupHasWarnings ? 'WARNING' : 'SOUND'}
                      </span>
                    </div>
                  </div>

                  {/* Category Items List */}
                  {!isCollapsed && (
                    <div className="divide-y divide-slate-800/60">
                      {group.results.map((item) => (
                        <div
                          key={item.validation_id}
                          onClick={() => setSelectedResult(item)}
                          className="p-3.5 hover:bg-slate-800/40 transition-all cursor-pointer flex flex-wrap items-center justify-between gap-4"
                        >
                          <div className="flex items-start gap-3 max-w-3xl">
                            <div className="pt-0.5">{getSeverityBadge(item.severity || item.status || 'PASS')}</div>
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-teal-300">
                                  {item.validation_id}
                                </span>
                                {item.affected_module && (
                                  <span className="px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 text-[10px] font-mono">
                                    {item.affected_module}
                                  </span>
                                )}
                                {item.unitName && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60 text-[10px]">
                                    {item.unitName}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-200">{item.description}</p>
                              {item.affected_ledger && (
                                <p className="text-[11px] text-slate-400 font-mono">
                                  Ledger: {item.affected_ledger}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-4 text-xs">
                            {item.difference !== undefined && item.difference !== null && item.difference !== 0 && (
                              <div className="text-right">
                                <span className="text-[10px] text-slate-500 uppercase block">Variance</span>
                                <span className="font-mono font-bold text-rose-400">
                                  {formatCurrency(item.difference)}
                                </span>
                              </div>
                            )}

                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedResult(item);
                              }}
                              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-md border border-slate-700"
                            >
                              Inspect →
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* ── All Checks Flat Tabular View ── */
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">Check ID</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Category / Module</th>
                  <th className="py-3 px-4">Description / Ledger</th>
                  <th className="py-3 px-4 text-right">Expected / Actual</th>
                  <th className="py-3 px-4 text-right">Variance</th>
                  <th className="py-3 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {data.results.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No validation checks match the filter criteria.
                    </td>
                  </tr>
                ) : (
                  data.results.map((r) => (
                    <tr
                      key={r.validation_id}
                      onClick={() => setSelectedResult(r)}
                      className="hover:bg-slate-800/40 cursor-pointer transition-all"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-teal-300 whitespace-nowrap">
                        {r.validation_id}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {getSeverityBadge(r.severity || r.status || 'PASS')}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="font-semibold text-slate-200">{r.category}</div>
                          {r.affected_module && (
                            <div className="text-[10px] text-slate-400 font-mono">{r.affected_module}</div>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <div className="space-y-0.5">
                          <p className="text-slate-200">{r.description}</p>
                          {r.affected_ledger && (
                            <p className="text-[11px] text-slate-400 font-mono">
                              Ledger: {r.affected_ledger}
                            </p>
                          )}
                          {r.unitName && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60 text-[10px]">
                              {r.unitName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-300 whitespace-nowrap">
                        {r.expected !== undefined && r.actual !== undefined ? (
                          <div className="space-y-0.5">
                            <div>Exp: {typeof r.expected === 'number' ? formatCurrency(r.expected) : r.expected}</div>
                            <div className="text-slate-400">
                              Act: {typeof r.actual === 'number' ? formatCurrency(r.actual) : r.actual}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                        {r.difference !== undefined && r.difference !== null && r.difference !== 0 ? (
                          <span className="font-bold text-rose-400">
                            {formatCurrency(r.difference)}
                          </span>
                        ) : (
                          <span className="text-slate-500">₹ 0.00</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedResult(r);
                          }}
                          className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-md border border-slate-700"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Detailed Inspection Modal / Drawer ── */}
      {selectedResult && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-6 shadow-2xl relative overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-base font-extrabold text-teal-300">
                    {selectedResult.validation_id}
                  </span>
                  {getSeverityBadge(selectedResult.severity || selectedResult.status || 'PASS')}
                  {selectedResult.unitName && (
                    <span className="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60 text-xs">
                      {selectedResult.unitName}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-bold text-white">
                  {selectedResult.category} — {selectedResult.affected_module || 'System Integrity'}
                </h3>
              </div>
              <button
                onClick={() => setSelectedResult(null)}
                className="text-slate-400 hover:text-white text-lg font-bold p-1 rounded-lg hover:bg-slate-800 transition-all"
              >
                ✕
              </button>
            </div>

            {/* Modal Details Body */}
            <div className="space-y-4 text-xs">
              <div className="bg-slate-950/80 p-4 rounded-xl border border-slate-800 space-y-2">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Description & Finding
                </span>
                <p className="text-sm text-slate-100 font-medium leading-relaxed">
                  {selectedResult.description}
                </p>
              </div>

              {/* Numerical Arithmetic Comparison */}
              {(selectedResult.expected !== undefined || selectedResult.difference !== undefined) && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-slate-950/70 p-3 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Expected</span>
                    <span className="font-mono font-bold text-slate-200">
                      {typeof selectedResult.expected === 'number'
                        ? formatCurrency(selectedResult.expected)
                        : selectedResult.expected ?? '—'}
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-3 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Actual</span>
                    <span className="font-mono font-bold text-slate-200">
                      {typeof selectedResult.actual === 'number'
                        ? formatCurrency(selectedResult.actual)
                        : selectedResult.actual ?? '—'}
                    </span>
                  </div>
                  <div className="bg-slate-950/70 p-3 rounded-lg border border-slate-800">
                    <span className="text-[10px] text-slate-500 uppercase block">Variance / Discrepancy</span>
                    <span
                      className={`font-mono font-bold ${
                        selectedResult.difference && selectedResult.difference !== 0
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {formatCurrency(selectedResult.difference)}
                    </span>
                  </div>
                </div>
              )}

              {/* Lineage & Provenance Details */}
              <div className="bg-slate-950/70 p-3.5 rounded-xl border border-slate-800 space-y-2">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Affected Accounting Objects
                </span>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500">Affected Ledger: </span>
                    <span className="font-mono text-slate-300 font-semibold">
                      {selectedResult.affected_ledger || 'None (Statement Level)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Unit Context: </span>
                    <span className="text-slate-300 font-semibold">
                      {selectedResult.unitName || 'Consolidated (All Units)'}
                    </span>
                  </div>
                  {selectedResult.lineage?.statementLineId && (
                    <div>
                      <span className="text-slate-500">Statement Line ID: </span>
                      <span className="font-mono text-teal-300">
                        {selectedResult.lineage.statementLineId}
                      </span>
                    </div>
                  )}
                  {selectedResult.lineage?.noteNumber !== undefined && (
                    <div>
                      <span className="text-slate-500">Schedule / Note: </span>
                      <span className="font-mono text-teal-300">
                        Note {selectedResult.lineage.noteNumber}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Remediation Resolution Steps */}
              <div className="bg-teal-950/30 p-4 rounded-xl border border-teal-800/50 space-y-2">
                <div className="flex items-center gap-1.5 text-teal-300 font-bold">
                  <span>💡</span>
                  <span>Recommended Action & Remediation:</span>
                </div>
                <p className="text-teal-200/90 leading-relaxed">
                  {selectedResult.resolution ||
                    'Review the upstream ledger mapping, adjustments, or journal entries in the designated module.'}
                </p>
              </div>
            </div>

            {/* Modal Actions Footer */}
            <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {selectedResult.category?.includes('Branch') || selectedResult.affected_module?.includes('Consolidation') ? (
                  onNavigateToConsolidation && (
                    <button
                      onClick={() => {
                        setSelectedResult(null);
                        onNavigateToConsolidation();
                      }}
                      className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold rounded-lg transition-all"
                    >
                      Open Consolidation Workbench →
                    </button>
                  )
                ) : selectedResult.lineage?.noteNumber ? (
                  onNavigateToNotes && (
                    <button
                      onClick={() => {
                        setSelectedResult(null);
                        onNavigateToNotes();
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all"
                    >
                      Open Note {selectedResult.lineage.noteNumber} →
                    </button>
                  )
                ) : (
                  onNavigateToFinancialStatementsWorkbench && (
                    <button
                      onClick={() => {
                        setSelectedResult(null);
                        onNavigateToFinancialStatementsWorkbench();
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-lg border border-slate-700 transition-all"
                    >
                      Open Statement Workbench →
                    </button>
                  )
                )}
              </div>

              <button
                onClick={() => setSelectedResult(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold rounded-lg transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
