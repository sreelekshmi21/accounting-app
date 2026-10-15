import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type {
  FinancialDrilldownRequest,
  FinancialDrilldownResult,
  FinancialDrilldownTargetType,
  DrilldownBreadcrumb,
  DrilldownComponentLine,
  DrilldownNodeContribution,
  DrilldownFSLIContribution,
  DrilldownLedgerDetail,
} from '../../../electron-api';

interface FinancialDrilldownModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRequest: FinancialDrilldownRequest | null;
}

type DrilldownTab = 'components' | 'nodes' | 'fslis' | 'ledgers' | 'adjustments' | 'validation';

export function formatDrilldownINR(val: number | null | undefined, options?: { showSign?: boolean; showZero?: boolean }): string {
  if (val === null || val === undefined) return '—';
  if (val === 0 && !options?.showZero) return '₹ 0.00';
  const isNegative = val < 0;
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (isNegative) return `-₹ ${formatted}`;
  if (options?.showSign && val > 0) return `+₹ ${formatted}`;
  return `₹ ${formatted}`;
}

export default function FinancialDrilldownModal({
  isOpen,
  onClose,
  initialRequest,
}: FinancialDrilldownModalProps) {
  // Navigation stack for back/forward drilldown progression
  const [navStack, setNavStack] = useState<FinancialDrilldownRequest[]>([]);
  const [stackIndex, setStackIndex] = useState<number>(0);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<FinancialDrilldownResult | null>(null);
  const [activeTab, setActiveTab] = useState<DrilldownTab>('components');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);

  // Initialize or reset navigation stack on modal open
  useEffect(() => {
    if (isOpen && initialRequest) {
      setNavStack([initialRequest]);
      setStackIndex(0);
      setActiveTab('components');
      setLedgerSearch('');
    } else if (!isOpen) {
      setData(null);
      setError(null);
    }
  }, [isOpen, initialRequest]);

  const currentRequest = navStack[stackIndex] || null;

  // Fetch drilldown data from backend IPC
  const fetchDrilldown = useCallback(async (req: FinancialDrilldownRequest) => {
    try {
      setLoading(true);
      setError(null);
      if (window.electronAPI?.getFinancialDrilldown) {
        const res = await window.electronAPI.getFinancialDrilldown(req);
        setData(res);
        // Default tab selection based on content availability
        if (res.target.targetType === 'LEDGER') {
          setActiveTab('ledgers');
        } else if (res.components.length > 0) {
          setActiveTab('components');
        } else if (res.ledgers.length > 0) {
          setActiveTab('ledgers');
        } else if (res.nodes.length > 0) {
          setActiveTab('nodes');
        }
      } else {
        throw new Error('Electron API method "getFinancialDrilldown" is unavailable in preload bridge.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && currentRequest) {
      fetchDrilldown(currentRequest);
    }
  }, [isOpen, currentRequest, fetchDrilldown]);

  // Navigate deeper into a child target
  const handleDrillInto = (targetType: FinancialDrilldownTargetType, targetId: string) => {
    if (!currentRequest) return;
    const nextReq: FinancialDrilldownRequest = {
      ...currentRequest,
      targetType,
      targetId,
      noteLineId: undefined,
    };
    // Truncate forward history and push new request
    const newStack = [...navStack.slice(0, stackIndex + 1), nextReq];
    setNavStack(newStack);
    setStackIndex(newStack.length - 1);
    setLedgerSearch('');
  };

  // Navigate back
  const handleBack = () => {
    if (stackIndex > 0) {
      setStackIndex(stackIndex - 1);
      setLedgerSearch('');
    }
  };

  // Jump to specific breadcrumb
  const handleJumpToBreadcrumb = (b: DrilldownBreadcrumb, idx: number) => {
    if (idx === data?.breadcrumbs.length! - 1) return; // already here
    if (b.level === 'KPI') {
      handleDrillInto('KPI', b.id);
    } else if (b.level === 'STATEMENT') {
      if (b.id === 'BS' || b.id === 'IE') {
        // top of statement
        handleDrillInto('KPI', b.id === 'BS' ? 'TOTAL_ASSETS' : 'TOTAL_INCOME');
      } else {
        handleDrillInto('STATEMENT_LINE', b.id);
      }
    } else if (b.level === 'NOTE') {
      handleDrillInto('NOTE', b.id);
    } else if (b.level === 'NODE') {
      handleDrillInto('REPORTING_NODE', b.id);
    } else if (b.level === 'FSLI') {
      handleDrillInto('FSLI', b.id);
    } else if (b.level === 'LEDGER') {
      handleDrillInto('LEDGER', b.id);
    }
  };

  // Filtered ledgers based on search query
  const filteredLedgers = useMemo(() => {
    if (!data?.ledgers) return [];
    if (!ledgerSearch.trim()) return data.ledgers;
    const q = ledgerSearch.toLowerCase().trim();
    return data.ledgers.filter(
      (l) =>
        l.ledgerName.toLowerCase().includes(q) ||
        (l.ledgerCode && l.ledgerCode.toLowerCase().includes(q)) ||
        (l.tallyGroupName && l.tallyGroupName.toLowerCase().includes(q)) ||
        l.unitName.toLowerCase().includes(q) ||
        l.fsliName.toLowerCase().includes(q) ||
        l.fsliCode.toLowerCase().includes(q) ||
        l.nodeName.toLowerCase().includes(q),
    );
  }, [data?.ledgers, ledgerSearch]);

  const copyBreakdownSummary = () => {
    if (!data) return;
    const lines = [
      `FINANCIAL DRILLDOWN SUMMARY: ${data.target.title}`,
      `Scope: ${data.context.scope}${data.context.unitName ? ` (${data.context.unitName})` : ''} | FY: ${data.context.financialYearLabel}`,
      `Reported CY: ${formatDrilldownINR(data.target.reportedAmountCY)}`,
      data.target.hasPY ? `Reported PY: ${formatDrilldownINR(data.target.reportedAmountPY)}` : 'PY: Unavailable',
      data.target.changeAmount !== null ? `Variance: ${formatDrilldownINR(data.target.changeAmount, { showSign: true })} (${data.target.changePercent}%)` : '',
      `Formula: ${data.target.calculationFormula || 'N/A'}`,
      '--------------------------------------------------',
      'COMPONENTS:',
      ...data.components.map((c) => `  ${c.label} (${c.reference || 'Line'}): CY ${formatDrilldownINR(c.cyAmount)}${c.hasPY ? ` | PY ${formatDrilldownINR(c.pyAmount)}` : ''}`),
      '--------------------------------------------------',
      `TOTAL CONTRIBUTING LEDGERS: ${data.summary.totalLedgerCount}`,
      ...data.ledgers.slice(0, 20).map((l) => `  ${l.ledgerName} [${l.unitName}] -> Net CY: ${formatDrilldownINR(l.cyReportedContribution)} | ${l.mappingPath}`),
    ];
    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="drilldown-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-hidden animate-fadeIn"
    >
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden text-slate-100">
        {/* ── Modal Header & Nav Bar ── */}
        <div className="bg-slate-850/90 border-b border-slate-800 px-6 py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {stackIndex > 0 && (
                <button
                  onClick={handleBack}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-400 border border-slate-700 flex items-center gap-1 transition-all"
                  title="Navigate back to previous drilldown level"
                >
                  <span>←</span>
                  <span>Back</span>
                </button>
              )}
              <div className="flex items-center gap-2">
                <span className="text-xl">🔍</span>
                <div>
                  <h3 id="drilldown-modal-title" className="text-lg font-bold text-slate-100 flex items-center gap-2">
                    <span>{data ? data.target.title : 'Financial Figure Drilldown'}</span>
                    {data?.target.reconciliationStatus === 'RECONCILED' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-400 border border-emerald-800/80">
                        ✓ Reconciled
                      </span>
                    )}
                    {data?.target.reconciliationStatus === 'MISMATCH' && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-950/80 text-rose-400 border border-rose-800/80">
                        ⚠ Mismatch ({formatDrilldownINR(data.target.reconciliationDifference)})
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {data?.target.subtitle || 'Tracing figure provenance from Dashboard to accounting sources'}
                  </p>
                </div>
              </div>
            </div>

            {/* Context Badges & Close */}
            <div className="flex items-center gap-2">
              {data && (
                <>
                  <span className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-slate-800 text-slate-300 border border-slate-700">
                    {data.context.scope === 'CONSOLIDATED' ? 'Consolidated' : `Unit: ${data.context.unitName || data.context.unitId}`}
                  </span>
                  <span className="text-[11px] font-mono font-semibold px-2.5 py-1 rounded-md bg-slate-800 text-teal-300 border border-slate-700">
                    {data.context.financialYearLabel}
                  </span>
                  <button
                    onClick={copyBreakdownSummary}
                    className="px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-all flex items-center gap-1"
                    title="Copy breakdown summary to clipboard"
                  >
                    <span>{copiedNotice ? '✓ Copied' : '📋 Copy'}</span>
                  </button>
                </>
              )}
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 flex items-center justify-center transition-all border border-slate-700/60"
                title="Close drilldown modal (Esc)"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Breadcrumb Navigation Trail */}
          {data && data.breadcrumbs.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap text-xs pt-1 border-t border-slate-800/80">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">Trace:</span>
              {data.breadcrumbs.map((b, idx) => {
                const isLast = idx === data.breadcrumbs.length - 1;
                return (
                  <React.Fragment key={`${b.level}-${b.id}-${idx}`}>
                    {idx > 0 && <span className="text-slate-600">/</span>}
                    <button
                      onClick={() => handleJumpToBreadcrumb(b, idx)}
                      disabled={isLast}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                        isLast
                          ? 'bg-teal-950/70 text-teal-300 border border-teal-800/80 font-bold'
                          : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer'
                      }`}
                    >
                      <span className="text-[9px] text-slate-500 uppercase mr-1">[{b.level}]</span>
                      <span>{b.label}</span>
                      {b.amountCY !== undefined && b.amountCY !== null && (
                        <span className="ml-1 text-slate-400">({formatDrilldownINR(b.amountCY)})</span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Content Area ── */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-400">
              <div className="w-8 h-8 border-2 border-teal-400 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm">Resolving authoritative multi-tier drilldown...</p>
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl bg-rose-950/50 border border-rose-800 text-rose-300 text-sm space-y-2">
              <h4 className="font-bold flex items-center gap-2">
                <span>⚠</span> Drilldown Error
              </h4>
              <p>{error}</p>
            </div>
          ) : data ? (
            <>
              {/* Primary Financial Numbers Highlight Banner */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-5 rounded-xl bg-slate-950/60 border border-slate-800/90 shadow-inner">
                {/* CY Reported */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Current Year ({data.context.financialYearLabel})
                  </span>
                  <div className="text-2xl font-black text-slate-100 font-mono">
                    {formatDrilldownINR(data.target.reportedAmountCY)}
                  </div>
                  <span className="text-[10px] text-teal-400 font-medium">Authoritative Reported Figure</span>
                </div>

                {/* PY Reported */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Previous Year {data.context.previousFinancialYearLabel ? `(${data.context.previousFinancialYearLabel})` : ''}
                  </span>
                  <div className="text-2xl font-black font-mono">
                    {data.target.hasPY && data.target.reportedAmountPY !== null ? (
                      <span className="text-slate-300">{formatDrilldownINR(data.target.reportedAmountPY)}</span>
                    ) : (
                      <span className="text-slate-500 text-base italic">PY: Unavailable</span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500">
                    {data.target.hasPY ? 'Comparative Benchmark' : 'No PY figure substituted with zero'}
                  </span>
                </div>

                {/* Variance / Shift */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Variance (CY vs PY)
                  </span>
                  <div className="text-2xl font-black font-mono">
                    {data.target.changeAmount !== null ? (
                      <span className={data.target.changeAmount >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {formatDrilldownINR(data.target.changeAmount, { showSign: true })}
                      </span>
                    ) : (
                      <span className="text-slate-500 text-base">—</span>
                    )}
                  </div>
                  {data.target.changePercent !== null && (
                    <span className={`text-[10px] font-bold ${data.target.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {data.target.changePercent > 0 ? '+' : ''}{data.target.changePercent}% YoY Shift
                    </span>
                  )}
                </div>

                {/* Contributing Ledger Count & Scope */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Contributing Accounts
                  </span>
                  <div className="text-2xl font-black text-slate-100 font-mono">
                    {data.summary.totalLedgerCount}{' '}
                    <span className="text-xs font-normal text-slate-400">ledgers</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-400">
                    <span>{data.summary.totalFSLICount} FSLIs</span>
                    <span>•</span>
                    <span>{data.summary.totalNodeCount} Nodes</span>
                  </div>
                </div>
              </div>

              {/* Calculation Formula / Explanation (if present) */}
              {data.target.calculationFormula && (
                <div className="p-3.5 rounded-xl bg-slate-850 border border-slate-750 flex items-start gap-3 text-xs">
                  <span className="text-teal-400 text-base mt-0.5">ℹ️</span>
                  <div className="space-y-0.5">
                    <span className="font-bold text-slate-300 uppercase tracking-wider text-[10px]">
                      Calculation Logic & Composition
                    </span>
                    <p className="text-slate-300 font-mono">{data.target.calculationFormula}</p>
                  </div>
                </div>
              )}

              {/* ── Exploration Tabs ── */}
              <div className="border-b border-slate-800 flex items-center gap-2">
                <button
                  onClick={() => setActiveTab('components')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'components'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>📊</span>
                  <span>Components & Calculation</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400">
                    {data.components.length}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('nodes')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'nodes'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🏛️</span>
                  <span>Reporting Nodes</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400">
                    {data.nodes.length}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('fslis')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'fslis'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>🏷️</span>
                  <span>Contributing FSLIs</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-400">
                    {data.fslis.length}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('ledgers')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'ledgers'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>📒</span>
                  <span>Ledger Accounts & Mapping</span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-teal-300 font-bold">
                    {data.ledgers.length}
                  </span>
                </button>

                <button
                  onClick={() => setActiveTab('adjustments')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'adjustments'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>⚖️</span>
                  <span>Adjustments & Eliminations</span>
                  {(data.adjustments.length > 0 || data.eliminations.length > 0) && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                      {data.adjustments.length + data.eliminations.length}
                    </span>
                  )}
                </button>

                <button
                  onClick={() => setActiveTab('validation')}
                  className={`px-4 py-2 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 ${
                    activeTab === 'validation'
                      ? 'border-teal-400 text-teal-400 bg-slate-800/40'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>✅</span>
                  <span>Validation Audit</span>
                  {data.validationNotices.length > 0 && (
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-950 text-rose-300 border border-rose-800">
                      {data.validationNotices.length}
                    </span>
                  )}
                </button>
              </div>

              {/* ── TAB 1: Components & Calculation ── */}
              {activeTab === 'components' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <p>
                      Click any line below to drill deeper into its specific schedule, note lines, or ledgers.
                    </p>
                    <span className="font-mono">{data.components.length} components</span>
                  </div>

                  {data.components.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
                      No further sub-components. Switch to the <strong>Ledger Accounts</strong> tab to inspect underlying trial balance accounts.
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                          <tr>
                            <th className="py-3 px-4">Line Item / Schedule</th>
                            <th className="py-3 px-3">Reference</th>
                            <th className="py-3 px-4 text-right">Current Year (CY)</th>
                            <th className="py-3 px-4 text-right">Previous Year (PY)</th>
                            <th className="py-3 px-3 text-right">Variance</th>
                            <th className="py-3 px-3 text-center">Ledgers</th>
                            <th className="py-3 px-3 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {data.components.map((comp) => {
                            const isClickable = comp.isClickable && comp.targetType && comp.targetId;
                            return (
                              <tr
                                key={comp.id}
                                onClick={() => isClickable && handleDrillInto(comp.targetType!, comp.targetId!)}
                                className={`transition-colors ${
                                  comp.type === 'SUBTOTAL'
                                    ? 'bg-slate-850/60 font-bold text-slate-100'
                                    : comp.type === 'TOTAL'
                                    ? 'bg-teal-950/20 font-black text-teal-300'
                                    : 'hover:bg-slate-800/40'
                                } ${isClickable ? 'cursor-pointer hover:bg-slate-800/60' : ''}`}
                              >
                                <td className="py-2.5 px-4 font-sans" style={{ paddingLeft: `${Math.max(1, (comp.depth || 0) * 1.5 + 1)}rem` }}>
                                  <div className="flex items-center gap-2">
                                    {comp.type === 'SUBTOTAL' && <span className="text-teal-400 font-bold">∑</span>}
                                    <span className={comp.type === 'SUBTOTAL' ? 'font-bold' : ''}>
                                      {comp.label}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-slate-400 text-[11px] font-sans">
                                  {comp.reference || '—'}
                                </td>
                                <td className="py-2.5 px-4 text-right font-bold text-slate-100">
                                  {formatDrilldownINR(comp.cyAmount)}
                                </td>
                                <td className="py-2.5 px-4 text-right text-slate-400">
                                  {comp.hasPY && comp.pyAmount !== null ? (
                                    formatDrilldownINR(comp.pyAmount)
                                  ) : (
                                    <span className="text-slate-600 italic">Unavailable</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  {comp.changeAmount !== null ? (
                                    <span className={comp.changeAmount >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                                      {formatDrilldownINR(comp.changeAmount, { showSign: true })}
                                    </span>
                                  ) : (
                                    <span className="text-slate-600">—</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-center text-slate-400 font-sans">
                                  {comp.ledgerCount !== undefined ? comp.ledgerCount : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-center">
                                  {isClickable ? (
                                    <span className="text-teal-400 hover:text-teal-300 font-sans font-bold text-[11px]">
                                      Drill →
                                    </span>
                                  ) : (
                                    <span className="text-slate-600 font-sans">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 2: Reporting Nodes ── */}
              {activeTab === 'nodes' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <p>Sub-schedules and Reporting Nodes mapped in authoritative Phase 10 hierarchy.</p>
                    <span className="font-mono">{data.nodes.length} nodes</span>
                  </div>

                  {data.nodes.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
                      No distinct reporting nodes mapped to this level.
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                          <tr>
                            <th className="py-3 px-4">Node Code</th>
                            <th className="py-3 px-4">Node Name</th>
                            <th className="py-3 px-3">Schedule</th>
                            <th className="py-3 px-3 text-right">CY Debit</th>
                            <th className="py-3 px-3 text-right">CY Credit</th>
                            <th className="py-3 px-4 text-right">CY Net Contribution</th>
                            <th className="py-3 px-3 text-center">Ledgers</th>
                            <th className="py-3 px-3 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {data.nodes.map((node) => (
                            <tr
                              key={node.nodeCode}
                              onClick={() => handleDrillInto('REPORTING_NODE', node.nodeCode)}
                              className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-4 font-bold text-teal-400">{node.nodeCode}</td>
                              <td className="py-2.5 px-4 font-sans text-slate-200">{node.nodeName}</td>
                              <td className="py-2.5 px-3 text-slate-400">{node.scheduleCode}</td>
                              <td className="py-2.5 px-3 text-right text-slate-300">{formatDrilldownINR(node.cyDebit)}</td>
                              <td className="py-2.5 px-3 text-right text-slate-300">{formatDrilldownINR(node.cyCredit)}</td>
                              <td className="py-2.5 px-4 text-right font-bold text-slate-100">
                                {formatDrilldownINR(node.cyNet)}
                              </td>
                              <td className="py-2.5 px-3 text-center text-slate-400 font-sans">{node.ledgerCount}</td>
                              <td className="py-2.5 px-3 text-center">
                                <span className="text-teal-400 hover:text-teal-300 font-sans font-bold text-[11px]">
                                  Inspect →
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 3: Contributing FSLIs ── */}
              {activeTab === 'fslis' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <p>Financial Statement Line Items (FSLI) mapped in Phase 5–7 pipeline.</p>
                    <span className="font-mono">{data.fslis.length} FSLIs</span>
                  </div>

                  {data.fslis.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
                      No distinct FSLIs mapped at this target level.
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                          <tr>
                            <th className="py-3 px-4">FSLI Code</th>
                            <th className="py-3 px-4">FSLI Name</th>
                            <th className="py-3 px-3">Category</th>
                            <th className="py-3 px-3">Reporting Node</th>
                            <th className="py-3 px-3 text-right">Debit</th>
                            <th className="py-3 px-3 text-right">Credit</th>
                            <th className="py-3 px-4 text-right">Net Contribution</th>
                            <th className="py-3 px-3 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {data.fslis.map((fsli) => (
                            <tr
                              key={fsli.fsliCode}
                              onClick={() => handleDrillInto('FSLI', fsli.fsliCode)}
                              className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-4 font-bold text-teal-400">{fsli.fsliCode}</td>
                              <td className="py-2.5 px-4 font-sans text-slate-200">{fsli.fsliName}</td>
                              <td className="py-2.5 px-3 text-slate-400 font-sans">{fsli.category}</td>
                              <td className="py-2.5 px-3 text-slate-400">{fsli.reportingNodeCode}</td>
                              <td className="py-2.5 px-3 text-right text-slate-300">{formatDrilldownINR(fsli.cyDebit)}</td>
                              <td className="py-2.5 px-3 text-right text-slate-300">{formatDrilldownINR(fsli.cyCredit)}</td>
                              <td className="py-2.5 px-4 text-right font-bold text-slate-100">
                                {formatDrilldownINR(fsli.cyNet)}
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <span className="text-teal-400 hover:text-teal-300 font-sans font-bold text-[11px]">
                                  Inspect →
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 4: Ledger Accounts & Mapping (Authoritative Traceability) ── */}
              {activeTab === 'ledgers' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Authoritative Contributing Ledger Accounts ({data.ledgers.length})
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Sourced from imported Trial Balance, enriched with Phase 5–7 mapping provenance and Phase 8/9 adjustments.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <input
                        type="text"
                        value={ledgerSearch}
                        onChange={(e) => setLedgerSearch(e.target.value)}
                        placeholder="Filter ledgers, codes, groups..."
                        className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-teal-400 w-full sm:w-64"
                      />
                      {ledgerSearch && (
                        <button
                          onClick={() => setLedgerSearch('')}
                          className="text-xs text-slate-400 hover:text-slate-200 px-2 py-1"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredLedgers.length === 0 ? (
                    <div className="p-8 text-center text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
                      {ledgerSearch
                        ? `No ledger accounts matching "${ledgerSearch}".`
                        : 'No contributing ledger balances found for this reporting figure.'}
                    </div>
                  ) : (
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900 overflow-x-auto">
                      <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                          <tr>
                            <th className="py-3 px-4">Unit</th>
                            <th className="py-3 px-4">Ledger Account</th>
                            <th className="py-3 px-3">Tally Group</th>
                            <th className="py-3 px-3 text-right">Opening Bal</th>
                            <th className="py-3 px-3 text-right">Debit Total</th>
                            <th className="py-3 px-3 text-right">Credit Total</th>
                            <th className="py-3 px-3 text-right">Closing Bal</th>
                            <th className="py-3 px-4 text-right">Reported Contribution</th>
                            <th className="py-3 px-4">Mapping Path & Provenance</th>
                            <th className="py-3 px-3 text-center">Impact Badges</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                          {filteredLedgers.map((l) => (
                            <tr
                              key={`${l.ledgerId}-${l.unitId}`}
                              onClick={() => handleDrillInto('LEDGER', l.ledgerId)}
                              className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-4 font-sans text-slate-300">
                                <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-semibold">
                                  {l.unitName}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 font-sans font-bold text-slate-100">
                                {l.ledgerName}
                                {l.ledgerCode && (
                                  <span className="text-[10px] text-slate-500 font-mono ml-1.5">
                                    ({l.ledgerCode})
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-sans text-slate-400">
                                {l.tallyGroupName || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-400">
                                {formatDrilldownINR(l.openingBalance)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-300">
                                {formatDrilldownINR(l.debitTotal)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-300">
                                {formatDrilldownINR(l.creditTotal)}
                              </td>
                              <td className="py-2.5 px-3 text-right text-slate-300">
                                {formatDrilldownINR(l.closingBalance)}
                              </td>
                              <td className="py-2.5 px-4 text-right font-bold text-teal-300 font-mono text-xs">
                                {formatDrilldownINR(l.cyReportedContribution)}
                              </td>
                              <td className="py-2.5 px-4 font-sans text-slate-400 text-[10px]">
                                <span className="text-slate-300" title={l.mappingPath}>
                                  {l.mappingPath}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center font-sans">
                                <div className="flex items-center justify-center gap-1">
                                  {l.hasAdjustments && (
                                    <span
                                      className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-950 text-amber-300 border border-amber-800"
                                      title={`Phase 8 Adjustment Impact: ${formatDrilldownINR(l.adjustmentImpact)}`}
                                    >
                                      Adj
                                    </span>
                                  )}
                                  {l.hasEliminations && (
                                    <span
                                      className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-950 text-purple-300 border border-purple-800"
                                      title={`Phase 9 Elimination: ${formatDrilldownINR(l.eliminationImpact)}`}
                                    >
                                      Elim
                                    </span>
                                  )}
                                  {l.regroupingStatus && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-950 text-indigo-300 border border-indigo-800">
                                      P7
                                    </span>
                                  )}
                                  {l.classificationStatus && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-cyan-950 text-cyan-300 border border-cyan-800">
                                      P6
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* ── TAB 5: Adjustments & Eliminations ── */}
              {activeTab === 'adjustments' && (
                <div className="space-y-6">
                  {/* Phase 8 Adjustments */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                      <span>Phase 8 Adjustments ({data.adjustments.length})</span>
                      <span className="text-[10px] text-slate-500 font-normal">Audit-logged manual and standard audit adjustments</span>
                    </h4>

                    {data.adjustments.length === 0 ? (
                      <div className="p-4 rounded-lg bg-slate-950/40 border border-slate-800 text-xs text-slate-500">
                        No Phase 8 audit adjustments affecting the ledger accounts under this figure.
                      </div>
                    ) : (
                      <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                            <tr>
                              <th className="py-2.5 px-4">Adjustment #</th>
                              <th className="py-2.5 px-4">Type</th>
                              <th className="py-2.5 px-4">Description</th>
                              <th className="py-2.5 px-3">Status</th>
                              <th className="py-2.5 px-3 text-right">Debit</th>
                              <th className="py-2.5 px-4 text-right">Credit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                            {data.adjustments.map((a) => (
                              <tr key={a.adjustmentId} className="hover:bg-slate-800/40">
                                <td className="py-2 px-4 font-bold text-teal-400">{a.adjustmentNumber}</td>
                                <td className="py-2 px-4 font-sans text-slate-200">{a.adjustmentType}</td>
                                <td className="py-2 px-4 font-sans text-slate-400">{a.narration}</td>
                                <td className="py-2 px-3 font-sans">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-950 text-emerald-400 border border-emerald-800">
                                    {a.status}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-right text-slate-300">{formatDrilldownINR(a.debit)}</td>
                                <td className="py-2 px-4 text-right text-slate-300">{formatDrilldownINR(a.credit)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Phase 9 Interbranch Eliminations */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                      <span>Phase 9 Inter-Unit Eliminations ({data.eliminations.length})</span>
                      <span className="text-[10px] text-slate-500 font-normal">Internal transactions eliminated from consolidated statements</span>
                    </h4>

                    {data.eliminations.length === 0 ? (
                      <div className="p-4 rounded-lg bg-slate-950/40 border border-slate-800 text-xs text-slate-500">
                        No Phase 9 inter-branch eliminations affecting this figure.
                      </div>
                    ) : (
                      <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-850 text-slate-400 font-bold uppercase tracking-wider text-[10px] border-b border-slate-800">
                            <tr>
                              <th className="py-2.5 px-4">Elimination Type</th>
                              <th className="py-2.5 px-3">Unit A</th>
                              <th className="py-2.5 px-3">Unit B</th>
                              <th className="py-2.5 px-3 text-right">Eliminated Amount</th>
                              <th className="py-2.5 px-3">Status</th>
                              <th className="py-2.5 px-4">Consolidation Effect</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                            {data.eliminations.map((e) => (
                              <tr key={e.eliminationId} className="hover:bg-slate-800/40">
                                <td className="py-2 px-4 font-sans font-bold text-slate-200">{e.internalAccountType}</td>
                                <td className="py-2 px-3 font-sans text-slate-400">{e.sourceUnitName || e.sourceUnitId}</td>
                                <td className="py-2 px-3 font-sans text-slate-400">{e.counterpartyUnitName || e.counterpartyUnitId || '—'}</td>
                                <td className="py-2 px-3 text-right font-bold text-rose-400">
                                  {formatDrilldownINR(e.eliminatedAmount)}
                                </td>
                                <td className="py-2 px-3 font-sans">
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-950 text-indigo-300 border border-indigo-800">
                                    {e.status}
                                  </span>
                                </td>
                                <td className="py-2 px-4 font-sans text-slate-400 text-[10px]">
                                  {e.effectOnConsolidated}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ── TAB 6: Validation Audit ── */}
              {activeTab === 'validation' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <p>Phase 13 Final Validation audit notices and integrity checkpoints.</p>
                    <span className="font-mono">{data.validationNotices.length} notices</span>
                  </div>

                  {data.validationNotices.length === 0 ? (
                    <div className="p-8 text-center text-emerald-400 bg-emerald-950/20 rounded-xl border border-emerald-800/60 space-y-2">
                      <span className="text-2xl">✓</span>
                      <h4 className="font-bold text-sm">All Integrity Checks Passed</h4>
                      <p className="text-xs text-slate-400">
                        0 validation warnings, errors, or unmapped ledger alerts associated with this financial figure.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {data.validationNotices.map((v, i) => (
                        <div
                          key={i}
                          className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs ${
                            v.severity === 'ERROR'
                              ? 'bg-rose-950/50 border-rose-800 text-rose-300'
                              : v.severity === 'WARNING'
                              ? 'bg-amber-950/50 border-amber-800 text-amber-300'
                              : 'bg-slate-850 border-slate-700 text-slate-300'
                          }`}
                        >
                          <span className="text-base mt-0.5">
                            {v.severity === 'ERROR' ? '❌' : v.severity === 'WARNING' ? '⚠️' : 'ℹ️'}
                          </span>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold uppercase tracking-wider text-[10px] px-1.5 py-0.2 rounded bg-slate-900/80 border border-current">
                                {v.category}
                              </span>
                              <span className="font-semibold">{v.validationId}</span>
                            </div>
                            <p className="text-slate-300">{v.description}</p>
                            {v.resolution && (
                              <p className="text-slate-400 text-[11px] italic">Resolution: {v.resolution}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* ── Modal Footer ── */}
        <div className="bg-slate-850/90 border-t border-slate-800 px-6 py-3 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-teal-400" />
            <span>Phase 15.9 Read-Only Analytical Engine • 0 Database Mutations Guaranteed</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition-all"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
