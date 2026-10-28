import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import type {
  DashboardFinancialYearOption,
  DashboardUnitOption,
  DashboardConsolidationRunOption,
  DashboardPipelineSummary,
  DashboardOverviewData,
} from '../../electron-api';

export interface ReportingContextValue {
  // Active Reporting Context — Current Year (CY) & Prior Year (PY)
  financialYearId: string;
  financialYearLabel: string;
  cyStartDate: string | null;
  cyEndDate: string | null;
  cyHasData: boolean;

  previousFinancialYearId: string;
  previousFinancialYearLabel: string;
  pyStartDate: string | null;
  pyEndDate: string | null;
  pyHasData: boolean;

  // Comparative Status & Warnings
  isComparativeComplete: boolean;
  comparativeWarning: string | null;

  // Scope & Entities
  scope: 'CONSOLIDATED' | 'UNIT';
  entityId: string;
  entityName: string;
  unitId: string;
  unitName: string;
  consolidationRunId: string;

  // Available Dimensions & Options
  financialYears: DashboardFinancialYearOption[];
  units: DashboardUnitOption[];
  consolidationRuns: DashboardConsolidationRunOption[];
  pipelineSummary: DashboardPipelineSummary | null;
  overviewData: DashboardOverviewData | null;

  // Status
  isLoading: boolean;
  error: string | null;

  // Actions
  setFinancialYearId: (id: string) => void;
  setPreviousFinancialYearId: (id: string | null) => void;
  setCyAndPy: (cyId: string, pyId: string | null) => void;
  setScope: (scope: 'CONSOLIDATED' | 'UNIT') => void;
  setUnitId: (id: string) => void;
  setConsolidationRunId: (id: string) => void;
  refresh: () => Promise<void>;
}

const ReportingContext = createContext<ReportingContextValue | null>(null);

export interface ReportingProviderProps {
  children: React.ReactNode;
}

export function ReportingProvider({ children }: ReportingProviderProps) {
  const existingCtx = useContext(ReportingContext);
  if (existingCtx) {
    return <>{children}</>;
  }

  const [financialYears, setFinancialYears] = useState<DashboardFinancialYearOption[]>([]);
  const [units, setUnits] = useState<DashboardUnitOption[]>([]);
  const [consolidationRuns, setConsolidationRuns] = useState<DashboardConsolidationRunOption[]>([]);

  // CY State
  const [financialYearId, setFinancialYearIdState] = useState<string>('');
  const [financialYearLabel, setFinancialYearLabel] = useState<string>('');
  const [cyStartDate, setCyStartDate] = useState<string | null>(null);
  const [cyEndDate, setCyEndDate] = useState<string | null>(null);

  // PY State
  const [previousFinancialYearId, setPreviousFinancialYearIdState] = useState<string>('');
  const [previousFinancialYearLabel, setPreviousFinancialYearLabel] = useState<string>('');
  const [pyStartDate, setPyStartDate] = useState<string | null>(null);
  const [pyEndDate, setPyEndDate] = useState<string | null>(null);

  // Scope State
  const [scope, setScopeState] = useState<'CONSOLIDATED' | 'UNIT'>('CONSOLIDATED');
  const [entityId, setEntityId] = useState<string>('default-entity');
  const [entityName, setEntityName] = useState<string>('Santhigiri Ashram');
  const [unitId, setUnitIdState] = useState<string>('');
  const [unitName, setUnitName] = useState<string>('');
  const [consolidationRunId, setConsolidationRunIdState] = useState<string>('');

  const [pipelineSummary, setPipelineSummary] = useState<DashboardPipelineSummary | null>(null);
  const [overviewData, setOverviewData] = useState<DashboardOverviewData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Helper to derive dates and labels for given FY IDs from the options list
   */
  const resolveFyMetadata = useCallback((fys: DashboardFinancialYearOption[], id: string) => {
    const item = fys.find((f) => f.id === id);
    return {
      label: item?.label || '',
      startDate: item?.startDate || null,
      endDate: item?.endDate || null,
      hasData: Boolean(item?.hasDataInScope ?? item?.hasData),
    };
  }, []);

  /**
   * Loads reporting overview and dimension metadata from main process via IPC.
   */
  const loadOverview = useCallback(
    async (
      targetCyId?: string,
      targetPyId?: string | null,
      targetScope?: 'CONSOLIDATED' | 'UNIT',
      targetUnitId?: string,
      targetRunId?: string,
    ) => {
      try {
        setIsLoading(true);
        setError(null);

        const effectiveCy = targetCyId !== undefined ? targetCyId : financialYearId;
        const effectivePy = targetPyId !== undefined ? targetPyId : previousFinancialYearId;
        const effectiveScope = targetScope !== undefined ? targetScope : scope;
        const effectiveUnit = targetUnitId !== undefined ? targetUnitId : unitId;
        const effectiveRun = targetRunId !== undefined ? targetRunId : consolidationRunId;

        if (window.electronAPI?.getDashboardOverview) {
          const data: DashboardOverviewData = await window.electronAPI.getDashboardOverview(
            effectiveCy || undefined,
            {
              scope: effectiveScope,
              unitId: effectiveScope === 'UNIT' ? (effectiveUnit || undefined) : undefined,
              consolidationRunId: effectiveScope === 'CONSOLIDATED' ? (effectiveRun || undefined) : undefined,
              previousFinancialYearId: effectivePy || undefined,
            },
          );

          setOverviewData(data);
          setFinancialYears(data.financialYears);
          setUnits(data.units);
          setConsolidationRuns(data.consolidationRuns);
          setPipelineSummary(data.pipelineSummary);
          setEntityId(data.entityId);
          setEntityName(data.entityName);

          const ctx = data.selectedContext;
          setFinancialYearIdState(ctx.financialYearId);
          setFinancialYearLabel(ctx.financialYearLabel);

          // Update CY dates
          const cyMeta = resolveFyMetadata(data.financialYears, ctx.financialYearId);
          setCyStartDate(cyMeta.startDate);
          setCyEndDate(cyMeta.endDate);

          // Update PY
          const pyId = ctx.previousFinancialYearId || '';
          setPreviousFinancialYearIdState(pyId);
          setPreviousFinancialYearLabel(ctx.previousFinancialYearLabel || '');
          if (pyId) {
            const pyMeta = resolveFyMetadata(data.financialYears, pyId);
            setPyStartDate(pyMeta.startDate);
            setPyEndDate(pyMeta.endDate);
          } else {
            setPyStartDate(null);
            setPyEndDate(null);
          }

          setScopeState(ctx.scope === 'UNIT' ? 'UNIT' : 'CONSOLIDATED');

          if (ctx.unitId) {
            setUnitIdState(ctx.unitId);
            setUnitName(ctx.unitName || '');
          } else if (data.units.length > 0) {
            setUnitIdState(data.units[0].id);
            setUnitName(data.units[0].name);
          }

          if (ctx.consolidationRunId) {
            setConsolidationRunIdState(ctx.consolidationRunId);
          } else if (data.consolidationRuns.length > 0) {
            setConsolidationRunIdState(data.consolidationRuns[0].id);
          }
        } else {
          setError('Reporting bridge is unavailable.');
        }
      } catch (err: any) {
        console.error('Failed to load reporting overview:', err);
        setError(err?.message || 'Failed to initialize reporting context.');
      } finally {
        setIsLoading(false);
      }
    },
    [financialYearId, previousFinancialYearId, scope, unitId, consolidationRunId, resolveFyMetadata],
  );

  // Initial load
  useEffect(() => {
    loadOverview();
  }, []); // Run once on mount

  // Determine current scope data availability for CY and PY
  const cyOption = useMemo(() => financialYears.find((f) => f.id === financialYearId), [financialYears, financialYearId]);
  const pyOption = useMemo(() => financialYears.find((f) => f.id === previousFinancialYearId), [financialYears, previousFinancialYearId]);

  const cyHasData = Boolean(cyOption?.hasDataInScope ?? cyOption?.hasData);
  const pyHasData = Boolean(pyOption?.hasDataInScope ?? pyOption?.hasData);

  // Derive comparative completeness and clear warnings
  const { isComparativeComplete, comparativeWarning } = useMemo(() => {
    if (!previousFinancialYearId) {
      return {
        isComparativeComplete: false,
        comparativeWarning: 'No Prior Financial Year (PY) selected. Comparative reports will omit PY data.',
      };
    }
    if (!pyOption) {
      return {
        isComparativeComplete: false,
        comparativeWarning: 'Selected Prior Financial Year is invalid or missing from available records.',
      };
    }
    if (!pyHasData) {
      const scopeDesc = scope === 'UNIT' ? `unit "${unitName || 'Selected Unit'}"` : 'consolidated scope';
      return {
        isComparativeComplete: false,
        comparativeWarning: `Prior Year (${pyOption.label}) has no imported data for ${scopeDesc}. Comparative metrics cannot be generated.`,
      };
    }
    return {
      isComparativeComplete: true,
      comparativeWarning: null,
    };
  }, [previousFinancialYearId, pyOption, pyHasData, scope, unitName]);

  // Actions
  const setFinancialYearId = (id: string) => {
    if (id === previousFinancialYearId) {
      // Prevent CY and PY being the same year
      console.warn('Current Year (CY) and Previous Year (PY) cannot be the same.');
      return;
    }
    setFinancialYearIdState(id);
    const targetFy = financialYears.find((f) => f.id === id);
    if (targetFy) {
      setFinancialYearLabel(targetFy.label);
      setCyStartDate(targetFy.startDate || null);
      setCyEndDate(targetFy.endDate || null);
    }
    // Persist to database
    if (window.electronAPI?.setFinancialYearConfig) {
      window.electronAPI.setFinancialYearConfig(id, previousFinancialYearId || null, entityId).catch(console.error);
    }
    loadOverview(id, previousFinancialYearId, scope, unitId, consolidationRunId);
  };

  const setPreviousFinancialYearId = (id: string | null) => {
    const cleanPyId = id && id !== 'NONE' ? id : '';
    if (cleanPyId && cleanPyId === financialYearId) {
      console.warn('Previous Year (PY) cannot be the same as Current Year (CY).');
      return;
    }
    setPreviousFinancialYearIdState(cleanPyId);
    if (cleanPyId) {
      const targetFy = financialYears.find((f) => f.id === cleanPyId);
      if (targetFy) {
        setPreviousFinancialYearLabel(targetFy.label);
        setPyStartDate(targetFy.startDate || null);
        setPyEndDate(targetFy.endDate || null);
      }
    } else {
      setPreviousFinancialYearLabel('');
      setPyStartDate(null);
      setPyEndDate(null);
    }
    // Persist to database
    if (window.electronAPI?.setFinancialYearConfig) {
      window.electronAPI.setFinancialYearConfig(financialYearId, cleanPyId || null, entityId).catch(console.error);
    }
    loadOverview(financialYearId, cleanPyId, scope, unitId, consolidationRunId);
  };

  const setCyAndPy = (cyId: string, pyId: string | null) => {
    const cleanPyId = pyId && pyId !== 'NONE' ? pyId : '';
    if (cleanPyId && cleanPyId === cyId) {
      console.warn('Current Year (CY) and Previous Year (PY) cannot be the same.');
      return;
    }
    setFinancialYearIdState(cyId);
    setPreviousFinancialYearIdState(cleanPyId);
    // Persist to database
    if (window.electronAPI?.setFinancialYearConfig) {
      window.electronAPI.setFinancialYearConfig(cyId, cleanPyId || null, entityId).catch(console.error);
    }
    loadOverview(cyId, cleanPyId, scope, unitId, consolidationRunId);
  };

  const setScope = (newScope: 'CONSOLIDATED' | 'UNIT') => {
    setScopeState(newScope);
    loadOverview(financialYearId, previousFinancialYearId, newScope, unitId, consolidationRunId);
  };

  const setUnitId = (newUnitId: string) => {
    setUnitIdState(newUnitId);
    const targetUnit = units.find((u) => u.id === newUnitId);
    if (targetUnit) {
      setUnitName(targetUnit.name);
    }
    loadOverview(financialYearId, previousFinancialYearId, 'UNIT', newUnitId, consolidationRunId);
  };

  const setConsolidationRunId = (newRunId: string) => {
    setConsolidationRunIdState(newRunId);
    loadOverview(financialYearId, previousFinancialYearId, 'CONSOLIDATED', unitId, newRunId);
  };

  const refresh = async () => {
    await loadOverview(financialYearId, previousFinancialYearId, scope, unitId, consolidationRunId);
  };

  const value: ReportingContextValue = {
    financialYearId,
    financialYearLabel,
    cyStartDate,
    cyEndDate,
    cyHasData,
    previousFinancialYearId,
    previousFinancialYearLabel,
    pyStartDate,
    pyEndDate,
    pyHasData,
    isComparativeComplete,
    comparativeWarning,
    scope,
    entityId,
    entityName,
    unitId,
    unitName,
    consolidationRunId,
    financialYears,
    units,
    consolidationRuns,
    pipelineSummary,
    overviewData,
    isLoading,
    error,
    setFinancialYearId,
    setPreviousFinancialYearId,
    setCyAndPy,
    setScope,
    setUnitId,
    setConsolidationRunId,
    refresh,
  };

  return (
    <ReportingContext.Provider value={value}>
      {children}
    </ReportingContext.Provider>
  );
}

/**
 * Hook to consume authoritative Phase 15 reporting context.
 */
export function useReportingContext(): ReportingContextValue {
  const ctx = useContext(ReportingContext);
  if (!ctx) {
    throw new Error('useReportingContext must be used within a ReportingProvider');
  }
  return ctx;
}

