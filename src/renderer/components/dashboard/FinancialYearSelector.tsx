import React from 'react';
import type { DashboardFinancialYearOption } from '../../../electron-api';
import { useReportingContext } from '../../context/ReportingContext';

interface FinancialYearSelectorProps {
  financialYears?: DashboardFinancialYearOption[];
  selectedFyId?: string; // CY ID (for backward compatibility)
  onSelectFyId?: (id: string) => void;
  selectedPyId?: string; // PY ID
  onSelectPyId?: (id: string | null) => void;
  comparativeWarning?: string | null;
  disabled?: boolean;
  showDates?: boolean;
  showWarningBanner?: boolean;
  compact?: boolean;
}

export default function FinancialYearSelector({
  financialYears: propFinancialYears,
  selectedFyId: propSelectedFyId,
  onSelectFyId: propOnSelectFyId,
  selectedPyId: propSelectedPyId,
  onSelectPyId: propOnSelectPyId,
  comparativeWarning: propComparativeWarning,
  disabled = false,
  showDates = true,
  showWarningBanner = false,
  compact = false,
}: FinancialYearSelectorProps) {
  // Use context if props are not explicitly provided
  const context = useReportingContext();

  const financialYears = propFinancialYears ?? context.financialYears;
  const currentFyId = propSelectedFyId !== undefined ? propSelectedFyId : context.financialYearId;
  const previousFyId = propSelectedPyId !== undefined ? propSelectedPyId : context.previousFinancialYearId;

  const handleSelectCy = (id: string) => {
    if (propOnSelectFyId) {
      propOnSelectFyId(id);
    } else {
      context.setFinancialYearId(id);
    }
  };

  const handleSelectPy = (id: string) => {
    const cleanId = id === '' || id === 'NONE' ? null : id;
    if (propOnSelectPyId) {
      propOnSelectPyId(cleanId);
    } else {
      context.setPreviousFinancialYearId(cleanId);
    }
  };

  if (financialYears.length === 0) {
    return (
      <div className="flex items-center gap-1.5 bg-slate-800/90 border border-slate-700/80 rounded-lg px-2.5 py-1.5 shadow-sm text-slate-500 text-xs">
        <span className="font-semibold text-slate-400">CY / PY:</span>
        <span className="italic">No Financial Years Available</span>
      </div>
    );
  }

  const selectedCy = financialYears.find((f) => f.id === currentFyId);
  const selectedPy = financialYears.find((f) => f.id === previousFyId);

  const pyHasData = Boolean(selectedPy?.hasDataInScope ?? selectedPy?.hasData);
  const pyWarning = previousFyId && selectedPy && !pyHasData;

  const formatDates = (start?: string | null, end?: string | null) => {
    if (!start || !end) return '';
    return `${start} – ${end}`;
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {/* Current Year (CY) Selector */}
        <div className="flex items-center gap-1.5 bg-slate-800/95 border border-slate-700/80 rounded-lg px-2.5 py-1 shadow-sm">
          <label htmlFor="cy-selector" className="text-xs font-bold text-teal-400 whitespace-nowrap">
            CY:
          </label>
          <select
            id="cy-selector"
            value={currentFyId}
            onChange={(e) => handleSelectCy(e.target.value)}
            disabled={disabled}
            className="reporting-context-select text-xs font-semibold"
            title="Current Financial Year"
          >
            {!currentFyId && (
              <option value="" disabled>
                Select Current Year (CY)...
              </option>
            )}
            {financialYears.map((fy) => {
              const inScope = fy.hasDataInScope ?? fy.hasData;
              const isSelectedAsPy = fy.id === previousFyId;
              const dateInfo = fy.startDate && fy.endDate ? ` (${formatDates(fy.startDate, fy.endDate)})` : '';
              return (
                <option key={fy.id} value={fy.id} disabled={isSelectedAsPy}>
                  {fy.label}{dateInfo} {inScope ? '●' : (fy.hasData ? '◐' : '○')}{isSelectedAsPy ? ' (Active as PY)' : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* Previous Year (PY) Selector */}
        <div className="flex items-center gap-1.5 bg-slate-800/95 border border-slate-700/80 rounded-lg px-2.5 py-1 shadow-sm">
          <label htmlFor="py-selector" className="text-xs font-bold text-indigo-400 whitespace-nowrap">
            PY:
          </label>
          <select
            id="py-selector"
            value={previousFyId || ''}
            onChange={(e) => handleSelectPy(e.target.value)}
            disabled={disabled}
            className="reporting-context-select text-xs font-semibold"
            title="Previous Financial Year for Comparative Reporting"
          >
            <option value="">None / Not Selected</option>
            {financialYears.map((fy) => {
              const inScope = fy.hasDataInScope ?? fy.hasData;
              const isSelectedAsCy = fy.id === currentFyId;
              const dateInfo = fy.startDate && fy.endDate ? ` (${formatDates(fy.startDate, fy.endDate)})` : '';
              return (
                <option key={fy.id} value={fy.id} disabled={isSelectedAsCy}>
                  {fy.label}{dateInfo} {inScope ? '●' : (fy.hasData ? '◐' : '○')}{isSelectedAsCy ? ' (Active as CY)' : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* Date & Availability Badges */}
        {showDates && (
          <div className="hidden lg:flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/60 border border-slate-800 rounded-md px-2 py-0.5">
            {selectedCy && (
              <span>
                CY: <strong className="text-slate-200">{selectedCy.label}</strong>
                {selectedCy.startDate && selectedCy.endDate && (
                  <span className="text-slate-500 ml-1">({selectedCy.startDate} to {selectedCy.endDate})</span>
                )}
              </span>
            )}
            {selectedPy && (
              <>
                <span className="text-slate-600">|</span>
                <span>
                  PY: <strong className="text-indigo-300">{selectedPy.label}</strong>
                  {selectedPy.startDate && selectedPy.endDate && (
                    <span className="text-slate-500 ml-1">({selectedPy.startDate} to {selectedPy.endDate})</span>
                  )}
                  {pyWarning ? (
                    <span className="text-amber-400 font-bold ml-1" title="No imported data in current scope">⚠️ [No data]</span>
                  ) : (
                    <span className="text-emerald-400 font-bold ml-1" title="Data available">●</span>
                  )}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Warning Alert if comparative reporting is incomplete or PY lacks data */}
      {(showWarningBanner || pyWarning) && (
        <div className="text-[11px] px-2.5 py-1 rounded bg-amber-950/40 border border-amber-800/60 text-amber-300 flex items-center gap-1.5">
          <span>⚠️</span>
          <span>
            {propComparativeWarning ||
              context.comparativeWarning ||
              (pyWarning
                ? `Prior Year (${selectedPy?.label}) has no imported Trial Balance in this scope. Comparative figures will display as N/A.`
                : 'Comparative reporting incomplete.')}
          </span>
        </div>
      )}
    </div>
  );
}

