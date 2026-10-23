import React, { useState } from 'react';
import Header from './components/Header';
import Sidebar from './components/Sidebar';
import Dashboard from './pages/Dashboard';
import TrialBalance from './pages/TrialBalance';
import MappingWorkbench from './pages/MappingWorkbench';
import UnmappedTracker from './pages/UnmappedTracker';
import ClassificationEngine from './pages/ClassificationEngine';
import RegroupingWorkbench from './pages/RegroupingWorkbench';
import AdjustmentsWorkbench from './pages/AdjustmentsWorkbench';
import ConsolidationWorkbench from './pages/ConsolidationWorkbench';
import ReportingHierarchyWorkbench from './pages/ReportingHierarchyWorkbench';
import FsliNodeMappingWorkbench from './pages/FsliNodeMappingWorkbench';
import NotesSchedulesWorkbench from './pages/NotesSchedulesWorkbench';
import FinancialStatementsWorkbench from './pages/FinancialStatementsWorkbench';
import FinalValidationWorkbench from './pages/FinalValidationWorkbench';
import ExportWorkbench from './pages/ExportWorkbench';
import DashboardReporting from './pages/DashboardReporting';
import ReportingCentre from './pages/ReportingCentre';
import { ReportingProvider } from './context/ReportingContext';
import type { TrialBalanceImportResult } from '../electron-api';
import type { AppPage, ReportNavigationTarget } from '../report-catalogue-registry';

export type { AppPage };

export default function App() {
    const [activePage, setActivePage] = useState<AppPage>('reporting-centre');
    const [importResult, setImportResult] = useState<TrialBalanceImportResult | null>(null);
    const [navOptions, setNavOptions] = useState<ReportNavigationTarget | null>(null);

    /**
     * Called after import or batch load/delete — stores the result and
     * navigates to the Trial Balance view.
     */
    const handleImportComplete = (result: TrialBalanceImportResult | null) => {
        setImportResult(result);
        setActivePage('trial-balance');
    };

    /**
     * Centralized report launch handler from Reporting Centre or other workbenches.
     */
    const handleNavigateToReport = (target: ReportNavigationTarget) => {
        setNavOptions(target);
        setActivePage(target.page);
    };

    const renderPage = () => {
        switch (activePage) {
            case 'reporting-centre':
                return (
                    <ReportingCentre
                        onNavigateToReport={handleNavigateToReport}
                        onNavigateToExport={() => setActivePage('export-engine')}
                        onNavigateToValidation={() => setActivePage('final-validation')}
                    />
                );
            case 'dashboard-reporting':
                return (
                    <DashboardReporting
                        onNavigateToFinancialStatements={() => setActivePage('financial-statements')}
                        onNavigateToValidation={() => setActivePage('final-validation')}
                        onNavigateToConsolidation={() => setActivePage('consolidation')}
                        onNavigateToExport={() => setActivePage('export-engine')}
                        onNavigateToNotes={() => setActivePage('notes-schedules')}
                        onNavigateToReportingCentre={() => setActivePage('reporting-centre')}
                        initialTab={navOptions?.tab as any}
                        initialStatementType={navOptions?.statementType}
                    />
                );
            case 'export-engine':
                return (
                    <ExportWorkbench
                        onNavigateToFinalValidation={() => setActivePage('final-validation')}
                        onNavigateToFinancialStatements={() => setActivePage('financial-statements')}
                        onNavigateToNotes={() => setActivePage('notes-schedules')}
                        initialReportType={navOptions?.exportReportType}
                    />
                );
            case 'final-validation':
                return (
                    <FinalValidationWorkbench
                        onNavigateToExport={() => setActivePage('export-engine')}
                        onNavigateToFinancialStatements={() => setActivePage('financial-statements')}
                        onNavigateToNotes={() => setActivePage('notes-schedules')}
                        onNavigateToReporting={() => setActivePage('reporting-hierarchy')}
                        onNavigateToFsliNodeMapping={() => setActivePage('fsli-node-mapping')}
                        onNavigateToConsolidation={() => setActivePage('consolidation')}
                        onNavigateToAdjustments={() => setActivePage('adjustments')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                    />
                );
            case 'financial-statements':
                return (
                    <FinancialStatementsWorkbench
                        onNavigateToExport={() => setActivePage('export-engine')}
                        onNavigateToNotes={() => setActivePage('notes-schedules')}
                        onNavigateToReporting={() => setActivePage('reporting-hierarchy')}
                        onNavigateToConsolidation={() => setActivePage('consolidation')}
                        onNavigateToAdjustments={() => setActivePage('adjustments')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                        initialTab={navOptions?.tab as any}
                    />
                );
            case 'notes-schedules':
                return (
                    <NotesSchedulesWorkbench
                        onNavigateToReporting={() => setActivePage('reporting-hierarchy')}
                        onNavigateToConsolidation={() => setActivePage('consolidation')}
                        onNavigateToAdjustments={() => setActivePage('adjustments')}
                        onNavigateToRegrouping={() => setActivePage('regrouping')}
                        onNavigateToClassification={() => setActivePage('classification')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                    />
                );
            case 'reporting-hierarchy':
                return (
                    <ReportingHierarchyWorkbench
                        onNavigateToNotesSchedules={() => setActivePage('notes-schedules')}
                        onNavigateToFsliNodeMapping={() => setActivePage('fsli-node-mapping')}
                        onNavigateToConsolidation={() => setActivePage('consolidation')}
                        onNavigateToAdjustments={() => setActivePage('adjustments')}
                        onNavigateToRegrouping={() => setActivePage('regrouping')}
                        onNavigateToClassification={() => setActivePage('classification')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                        initialTab={navOptions?.tab as any}
                    />
                );
            case 'fsli-node-mapping':
                return (
                    <FsliNodeMappingWorkbench
                        onNavigateToReporting={() => setActivePage('reporting-hierarchy')}
                        onNavigateToNotesSchedules={() => setActivePage('notes-schedules')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                    />
                );
            case 'consolidation':
                return (
                    <ConsolidationWorkbench
                        onNavigateToAdjustments={() => setActivePage('adjustments')}
                        onNavigateToRegrouping={() => setActivePage('regrouping')}
                        onNavigateToClassification={() => setActivePage('classification')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                        initialTab={navOptions?.tab as any}
                    />
                );
            case 'adjustments':
                return (
                    <AdjustmentsWorkbench
                        onNavigateToRegrouping={() => setActivePage('regrouping')}
                        onNavigateToClassification={() => setActivePage('classification')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                    />
                );
            case 'regrouping':
                return (
                    <RegroupingWorkbench
                        onNavigateToClassification={() => setActivePage('classification')}
                        onNavigateToMapping={() => setActivePage('mapping')}
                    />
                );
            case 'unmapped-tracker':
                return (
                    <UnmappedTracker
                        onNavigateToWorkbench={() => setActivePage('mapping')}
                    />
                );
            case 'classification':
                return (
                    <ClassificationEngine
                        onNavigateToWorkbench={() => setActivePage('mapping')}
                    />
                );
            case 'mapping':
                return (
                    <MappingWorkbench
                        onNavigateToTrialBalance={() => setActivePage('trial-balance')}
                        onNavigateToUnmappedTracker={() => setActivePage('unmapped-tracker')}
                    />
                );
            case 'trial-balance':
                return (
                    <TrialBalance
                        importResult={importResult}
                        onImportComplete={handleImportComplete}
                    />
                );
            case 'dashboard':
            default:
                return (
                    <Dashboard
                        importResult={importResult}
                        onNavigateToTrialBalance={() => setActivePage('trial-balance')}
                        onImportComplete={handleImportComplete}
                    />
                );
        }
    };

    return (
        <ReportingProvider>
            <div className="app">
                <Header />

                <div className="app-body">
                    <Sidebar
                        activePage={activePage}
                        onPageChange={(page) => {
                            setNavOptions(null);
                            setActivePage(page);
                        }}
                    />

                    <div className="main-content">
                        {renderPage()}
                    </div>
                </div>
            </div>
        </ReportingProvider>
    );
}