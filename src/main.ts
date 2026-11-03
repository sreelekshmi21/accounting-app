import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import started from 'electron-squirrel-startup';
import { applyPendingDatabaseReset, scheduleDatabaseResetOnUninstall } from './db-reset';
import {
  initDatabase,
  closeDatabase,
  runSmokeTest,
  saveTrialBalance,
  getImportBatches,
  getSavedTrialBalance,
  deleteImportBatch,
  checkDuplicate,
  createFSLI,
  updateFSLI,
  toggleFSLIActive,
  getFSLIs,
  getAllFSLIs,
  getChildFSLIs,
  createMappingRule,
  getMappingRules,
  createLedgerMapping,
  getLedgerMappings,
  getLedgerMappingByLedger,
  // Phase 5 Step 2
  seedStandardFSLIs,
  generateMappingSuggestions,
  saveSuggestedMappings,
  // Phase 5 Step 3
  getMappingWorkbenchData,
  bulkUpdateLedgerMappings,
  applyMappingToSimilar,
  // Phase 5 Step 4
  updateMappingRule,
  toggleMappingRuleActive,
  deleteMappingRule,
  getAllMappingRules,
  getUnmappedTrackerData,
  // Phase 6
  getClassificationDataForYear,
  autoClassifyForYear,
  saveClassificationsForYear,
  resetClassificationsForYear,
  // Phase 7
  getRegroupingWorkbenchDataForYear,
  generateRegroupingSuggestionsForYear,
  approveRegroupingById,
  rejectRegroupingById,
  changeRegroupingById,
  applyRegroupingById,
  undoRegroupingById,
  createRegroupingRuleInDb,
  getRegroupingRulesFromDb,
  toggleRegroupingRuleAutoApplyInDb,
  getRegroupingAuditHistoryFromDb,
  // Phase 8
  getAdjustmentsWorkbenchDataForYear,
  createAdjustmentInDb,
  updateAdjustmentInDb,
  deleteAdjustmentInDb,
  submitAdjustmentForReviewInDb,
  approveAdjustmentInDb,
  rejectAdjustmentInDb,
  returnAdjustmentToDraftInDb,
  applyAdjustmentInDb,
  reverseAdjustmentInDb,
  getAdjustmentAuditHistoryFromDb,
  getAdjustedTrialBalanceFromDb,
  // Phase 9
  getConsolidationWorkbenchDataFromDb,
  createConsolidationRunInDb,
  detectInternalBalancesInDb,
  createEliminationInDb,
  updateEliminationInDb,
  deleteEliminationInDb,
  submitEliminationForReviewInDb,
  approveEliminationInDb,
  rejectEliminationInDb,
  applyEliminationInDb,
  reverseEliminationInDb,
  completeConsolidationRunInDb,
  cancelConsolidationRunInDb,
  getConsolidatedTrialBalanceFromDb,
  getConsolidatedBalanceSheetPreviewFromDb,
  getEliminationReviewDataFromDb,
  getConsolidationAuditHistoryFromDb,
  // Phase 10
  getReportingHierarchyDataFromDb,
  getLedgerProvenanceFromDb,
  saveLedgerReportingOverrideInDb,
  getFsliNodeMappingsFromDb,
  saveFsliNodeMappingInDb,
  deleteFsliNodeMappingFromDb,
  getReportingNodeOptionsFromDb,
  // Phase 11
  getNotesDataFromDb,
  getNoteDrillDownFromDb,
  // Phase 12
  getFinancialStatementsDataFromDb,
  getStatementDrillDownFromDb,
  // Phase 13
  runFinalValidationFromDb,
  exportFinalValidationReportFromDb,
  // Phase 14
  exportFinancialReportFromDb,
  getExportPreviewDataFromDb,
  // Phase 15
  getDashboardOverviewFromDb,
  getExecutiveFinancialSummaryFromDb,
  getIncomeExpenditureDashboardDataFromDb,
  getBalanceSheetDashboardDataFromDb,
  getComparativeReportingDataFromDb,
  getUnitConsolidatedReportingDataFromDb,
  runDashboardFoundationTests as runDashboardFoundationTestsFromDb,
  runDashboardExecutiveTests as runDashboardExecutiveTestsFromDb,
  runIncomeExpenditureTests as runIncomeExpenditureTestsFromDb,
  runBalanceSheetDashboardTests as runBalanceSheetDashboardTestsFromDb,
  runComparativeReportingTests as runComparativeReportingTestsFromDb,
  runUnitConsolidatedReportingTests as runUnitConsolidatedReportingTestsFromDb,
  getBranchDivisionReconciliationDashboardDataFromDb,
  runBranchDivisionReconciliationTests as runBranchDivisionReconciliationTestsFromDb,
  getValidationDashboardDataFromDb,
  runValidationDashboardTests as runValidationDashboardTestsFromDb,
  // Phase 15.9
  getFinancialDrilldownFromDb,
  runDrilldownTestsFromDb,
  // Unit Management (Minimal)
  getUnits,
  createUnit,
  // Unified Financial Year Configuration
  getFinancialYearConfig,
  setFinancialYearConfig,
} from './database';
import { runMappingModelTests } from './test-mapping-model';
import { runConsolidationReadinessTests } from './test-consolidation-readiness';
import { runAdjustmentsEngineTests } from './test-adjustments-engine';
import { runConsolidationEngineTests } from './test-consolidation-engine';
import { runReportingHierarchyEngineTests } from './test-fsli-reporting-engine';
import { runFinancialStatementEngineTests } from './test-financial-statement-engine';
import { runFinalValidationEngineTests } from './test-final-validation-engine';
import { runExportEngineTests } from './test-export-engine';
import { runReportCatalogueTests } from './test-report-catalogue';

// Squirrel.Windows uninstall hook: Squirrel removes only the program folder
// (%LOCALAPPDATA%), never userData (%APPDATA%). Schedule a database reset so a
// later reinstall starts with a fresh database. This runs synchronously here,
// before electron-squirrel-startup quits the app (it waits for Update.exe).
// `--squirrel-updated` (in-place Squirrel update) deliberately does NOT reset.
if (process.platform === 'win32' && process.argv[1] === '--squirrel-uninstall') {
  try {
    closeDatabase(); // defensive: the DB is never opened during a hook run
    const result = scheduleDatabaseResetOnUninstall(app.getPath('userData'));
    console.log('[DB Reset] Uninstall hook:', JSON.stringify(result));
  } catch (err) {
    console.error('[DB Reset] Uninstall hook failed:', err);
  }
}

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

const createWindow = () => {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }

  // DevTools are NOT opened automatically. They remain available on demand via
  // the default menu (View > Toggle Developer Tools) or Ctrl+Shift+I.
  // To auto-open them during development, start with ELECTRON_OPEN_DEVTOOLS=1
  // (ignored in packaged builds).
  if (!app.isPackaged && process.env.ELECTRON_OPEN_DEVTOOLS === '1') {
    mainWindow.webContents.openDevTools();
  }
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', () => {
  // Squirrel lifecycle hook runs (install/update/uninstall) must not open the
  // database or show a window; the app is about to quit.
  if (started) return;

  // Apply a reset scheduled by the uninstaller (no-op on ordinary launches).
  try {
    const reset = applyPendingDatabaseReset(app.getPath('userData'));
    if (reset.attempted) {
      console.log('[DB Reset] Pending reset applied:', JSON.stringify(reset));
    }
  } catch (err) {
    console.error('[DB Reset] Failed to apply pending reset:', err);
  }

  // Initialize SQLite database before creating any windows
  initDatabase();
  createWindow();
});

// Close database gracefully before the app quits
app.on('will-quit', () => {
  closeDatabase();
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.

// ── Helper: Resolve Python executable ─────────────────────────────────────────

/**
 * Resolves the path to the Python executable.
 * Tries 'python', 'python3', and 'py' in order.
 */
function findPythonExecutable(): Promise<string> {
  const candidates =
    process.platform === 'win32'
      ? ['python', 'python3', 'py']
      : ['python3', 'python'];

  return new Promise((resolve, reject) => {
    let idx = 0;

    function tryNext() {
      if (idx >= candidates.length) {
        reject(
          new Error(
            'Python not found. Please install Python 3.8+ and ensure it is on your PATH.',
          ),
        );
        return;
      }

      const candidate = candidates[idx++];
      execFile(candidate, ['--version'], (err) => {
        if (err) {
          tryNext();
        } else {
          resolve(candidate);
        }
      });
    }

    tryNext();
  });
}

interface ImporterCommand {
  command: string;
  args: string[];
}

/**
 * Resolves the command and arguments to execute the Tally trial balance importer.
 *
 * Precedence:
 * 1. Packaged Windows App: Uses tally_import.exe from process.resourcesPath.
 *    If missing in packaged mode on Windows, halts with a clear error rather
 *    than attempting to run unpackaged development script paths.
 * 2. Development standalone: Checks python/dist/tally_import.exe in project root.
 * 3. Development Python script: Falls back to python/tally_import.py using system Python.
 */
async function resolveImporterCommand(filePath: string): Promise<ImporterCommand> {
  // 1. Packaged application (resourcesPath/tally_import.exe)
  if (app.isPackaged) {
    const packagedExePath = path.join(process.resourcesPath, 'tally_import.exe');
    if (fs.existsSync(packagedExePath)) {
      return { command: packagedExePath, args: [filePath] };
    }

    if (process.platform === 'win32') {
      throw new Error(
        `Standalone importer executable was not found at expected path: ${packagedExePath}. Please reinstall or rebuild the application package.`
      );
    }
  }

  // 2. Development: prefer live script if available so engine changes take effect immediately
  const devScriptPath = path.join(app.getAppPath(), 'python', 'tally_import.py');
  if (fs.existsSync(devScriptPath)) {
    try {
      const pythonExe = await findPythonExecutable();
      return { command: pythonExe, args: [devScriptPath, filePath] };
    } catch {
      // Fallback to standalone binary if Python executable search fails
    }
  }

  // 3. Development standalone executable fallback (python/dist/tally_import.exe)
  const devExePath = path.join(app.getAppPath(), 'python', 'dist', 'tally_import.exe');
  if (fs.existsSync(devExePath)) {
    return { command: devExePath, args: [filePath] };
  }

  throw new Error(
    app.isPackaged
      ? 'The trial balance importer executable is missing from the application resources.'
      : `Trial balance importer script not found at ${devScriptPath}`
  );
}

// ── IPC Handlers ──────────────────────────────────────────────────────────────

/**
 * Opens a native file dialog for selecting a Tally-exported Trial Balance
 * Excel file (.xlsx or .xls). Returns structured file information on
 * successful selection, or null if the user cancels.
 */
ipcMain.handle('dialog:openTrialBalanceFile', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Select Tally Trial Balance Excel File',
    properties: ['openFile'],
    filters: [
      {
        name: 'Excel Files',
        extensions: ['xlsx', 'xls'],
      },
    ],
  });

  // User cancelled the dialog
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }

  const filePath = result.filePaths[0];
  const fileName = path.basename(filePath);
  const stats = fs.statSync(filePath);

  return {
    fileName,
    filePath,
    fileSize: stats.size,
    lastModified: stats.mtime.toISOString(),
  };
});

/**
 * Imports a Tally Trial Balance Excel file by spawning the Python
 * import engine as a child process. Reads canonical JSON from stdout.
 *
 * @param filePath - Absolute path to the Excel file.
 * @returns Canonical import result with ledgers, groups, and validation.
 */
ipcMain.handle(
  'trialBalance:import',
  async (_event: Electron.IpcMainInvokeEvent, filePath: string) => {
    try {
      if (!filePath || typeof filePath !== 'string') {
        throw new Error('A valid file path must be provided.');
      }
      if (!fs.existsSync(filePath)) {
        throw new Error(`Specified trial balance file does not exist: ${filePath}`);
      }

      // Resolve appropriate importer command (standalone executable or dev fallback)
      const { command, args } = await resolveImporterCommand(filePath);

      // Spawn process (handles paths with spaces safely via argument array)
      const result = await new Promise<string>((resolve, reject) => {
        execFile(
          command,
          args,
          {
            maxBuffer: 50 * 1024 * 1024, // 50 MB for large trial balances
            timeout: 120_000, // 2 minute timeout
            windowsHide: true,
          },
          (error, stdout, stderr) => {
            if (error) {
              const message =
                stderr?.trim() || error.message || 'Import engine process failed';
              reject(new Error(message));
              return;
            }
            resolve(stdout);
          },
        );
      });

      // Parse JSON output
      const parsed = JSON.parse(result);
      return parsed;
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Unknown error occurred';

      return {
        success: false,
        error: message,
        import_metadata: null,
        summary: null,
        validation: {
          is_valid: false,
          errors: [
            {
              type: 'PROCESS_ERROR',
              message: `Import engine error: ${message}`,
            },
          ],
          warnings: [],
        },
        groups: [],
        ledgers: [],
      };
    }
  },
);

/** Saves imported trial balance into SQLite (Phase 4). Accepts optional unitId and financialYear. */
ipcMain.handle('trialBalance:save', async (_event, importResult, unitId?: string, financialYear?: string) => {
  return saveTrialBalance(importResult, unitId, financialYear);
});

/** Retrieves list of saved import batches (Phase 4). */
ipcMain.handle('trialBalance:listBatches', async () => {
  return getImportBatches();
});

/** Loads a saved trial balance by batch ID (Phase 4). */
ipcMain.handle('trialBalance:loadSaved', async (_event, batchId: string) => {
  return getSavedTrialBalance(batchId);
});

/** Deletes a saved import batch and associated processing data. */
ipcMain.handle('trialBalance:deleteBatch', async (_event, batchId: string) => {
  return deleteImportBatch(batchId);
});

/** Checks if trial balance file is already saved (Phase 4). */
ipcMain.handle('trialBalance:checkDuplicate', async (_event, filePath: string, financialYear: string) => {
  return checkDuplicate(filePath, financialYear);
});

/**
 * Smoke test: verifies that better-sqlite3 is working correctly
 * in the Electron main process (INSERT, SELECT, transactions).
 */
ipcMain.handle('db:smokeTest', async () => {
  return runSmokeTest();
});

// ── Unit Management (Minimal) IPC Handlers ──────────────────────────────────

/** Lists all units for the default entity. */
ipcMain.handle('unit:list', async () => {
  return getUnits();
});

/** Creates a new unit under the default entity. */
ipcMain.handle('unit:create', async (_event, unitName: string, unitType?: string) => {
  return createUnit(unitName, unitType);
});

// ── Phase 5 Step 1: Mapping Data Model IPC Handlers ─────────────────────────

/** Creates a new FSLI entry. */
ipcMain.handle('mapping:createFSLI', async (_event, data) => {
  return createFSLI(data);
});

/** Updates a user-created FSLI entry. */
ipcMain.handle('mapping:updateFSLI', async (_event, id: string, data) => {
  return updateFSLI(id, data);
});

/** Toggles active status of an FSLI entry. */
ipcMain.handle('mapping:toggleFSLIActive', async (_event, id: string, active: boolean) => {
  return toggleFSLIActive(id, active);
});

/** Lists all active FSLIs. */
ipcMain.handle('mapping:listFSLIs', async () => {
  return getFSLIs();
});

/** Lists all FSLIs (including inactive). */
ipcMain.handle('mapping:listAllFSLIs', async (_event, includeInactive?: boolean) => {
  return getAllFSLIs(includeInactive !== false);
});

/** Lists child FSLIs of a given parent. */
ipcMain.handle('mapping:getChildFSLIs', async (_event, parentFSLIId: string) => {
  return getChildFSLIs(parentFSLIId);
});

/** Creates a new mapping rule. */
ipcMain.handle('mapping:createRule', async (_event, data) => {
  return createMappingRule(data);
});

/** Lists all active mapping rules. */
ipcMain.handle('mapping:listRules', async () => {
  return getMappingRules();
});

/** Creates a new ledger mapping. */
ipcMain.handle('mapping:createMapping', async (_event, data) => {
  return createLedgerMapping(data);
});

/** Lists all mappings for a given financial year. */
ipcMain.handle('mapping:listMappings', async (_event, financialYearId: string) => {
  return getLedgerMappings(financialYearId);
});

/** Gets a mapping for a specific ledger + financial year. */
ipcMain.handle('mapping:getMappingByLedger', async (_event, ledgerId: string, financialYearId: string) => {
  return getLedgerMappingByLedger(ledgerId, financialYearId);
});

/** Runs the Phase 5 mapping data model verification tests. */
ipcMain.handle('mapping:runTests', async () => {
  return runMappingModelTests();
});

/** Runs the Consolidation-Readiness verification tests. */
ipcMain.handle('consolidation:runReadinessTests', async () => {
  return runConsolidationReadinessTests();
});

// ── Phase 5 Step 2: Auto-Suggestion Engine IPC Handlers ──────────────────────

/** Seeds standard FSLIs. */
ipcMain.handle('mapping:seedFSLIs', async () => {
  return seedStandardFSLIs();
});

/** Generates explainable mapping suggestions for a given financial year and optional unit/batch. */
ipcMain.handle('mapping:generateSuggestions', async (_event, financialYearId: string, unitId?: string, importBatchId?: string) => {
  return generateMappingSuggestions(financialYearId, unitId, importBatchId);
});

/** Saves suggested mappings into the database. */
ipcMain.handle('mapping:saveSuggestions', async (_event, financialYearId: string, suggestions) => {
  return saveSuggestedMappings(financialYearId, suggestions);
});

// ── Phase 5 Step 3: Mapping Workbench UI IPC Handlers ────────────────────────

/** Fetches all consolidated data needed for the Mapping Workbench UI. */
ipcMain.handle('mapping:getWorkbenchData', async (_event, financialYearId?: string, unitId?: string, importBatchId?: string) => {
  return getMappingWorkbenchData(financialYearId, unitId, importBatchId);
});

/** Bulk updates multiple ledger mappings in a single transaction. */
ipcMain.handle('mapping:bulkUpdate', async (_event, financialYearId: string, updates) => {
  return bulkUpdateLedgerMappings(financialYearId, updates);
});

/** Applies an FSLI mapping to all similar ledgers sharing group/keyword. Optionally scoped to a unit. */
ipcMain.handle('mapping:applyToSimilar', async (_event, financialYearId: string, targetFSLIId: string, criteriaType: 'group' | 'keyword', criteriaValue: string, unitId?: string) => {
  return applyMappingToSimilar(financialYearId, targetFSLIId, criteriaType, criteriaValue, unitId);
});

// ── Phase 5 Step 4: User Mapping Rules & Unmapped Tracker IPC Handlers ───────

/** Updates an existing mapping rule. */
ipcMain.handle('mapping:updateRule', async (_event, ruleId: string, data) => {
  return updateMappingRule(ruleId, data);
});

/** Toggles active status of a mapping rule. */
ipcMain.handle('mapping:toggleRuleActive', async (_event, ruleId: string, active: boolean) => {
  return toggleMappingRuleActive(ruleId, active);
});

/** Deletes a mapping rule. */
ipcMain.handle('mapping:deleteRule', async (_event, ruleId: string) => {
  return deleteMappingRule(ruleId);
});

/** Lists all mapping rules (active and inactive). */
ipcMain.handle('mapping:listAllRules', async (_event, scopeFilter) => {
  return getAllMappingRules(scopeFilter);
});

/** Fetches consolidated unmapped tracker data with materiality calculations. */
ipcMain.handle('mapping:getUnmappedTrackerData', async (_event, financialYearId?: string, materialityThreshold?: number) => {
  return getUnmappedTrackerData(financialYearId, materialityThreshold);
});

// ── Phase 6: Classification Engine IPC Handlers ────────────────────────────

/** Fetches classification data scoped by financial year, unit, and import batch. */
ipcMain.handle('classification:getData', async (_event, financialYearId?: string, unitId?: string, importBatchId?: string) => {
  return getClassificationDataForYear(financialYearId, unitId, importBatchId);
});

/** Runs auto-classification for ledgers in the given scope. */
ipcMain.handle('classification:autoClassify', async (_event, financialYearId: string, unitId?: string, importBatchId?: string) => {
  return autoClassifyForYear(financialYearId, unitId, importBatchId);
});

/** Saves manual classification updates. */
ipcMain.handle('classification:save', async (_event, financialYearId: string, items: import('./electron-api').ClassificationUpdateItem[]) => {
  return saveClassificationsForYear(financialYearId, items);
});

/** Resets classification decisions for ledgers in the given scope. */
ipcMain.handle('classification:reset', async (_event, financialYearId: string, unitId?: string, importBatchId?: string) => {
  return resetClassificationsForYear(financialYearId, unitId, importBatchId);
});

// ── Phase 7: Regrouping Engine IPC Handlers ────────────────────────────────

/** Fetches regrouping workbench data for a financial year, optionally scoped by unit and import batch. */
ipcMain.handle('regrouping:getWorkbenchData', async (_event, financialYearId?: string, unitId?: string, importBatchId?: string) => {
  return getRegroupingWorkbenchDataForYear(financialYearId, unitId, importBatchId);
});

/** Runs detection engine to generate regrouping suggestions for the specified scope. */
ipcMain.handle('regrouping:generateSuggestions', async (_event, financialYearId: string, unitId?: string, importBatchId?: string) => {
  return generateRegroupingSuggestionsForYear(financialYearId, unitId, importBatchId);
});

/** Approves a regrouping result. */
ipcMain.handle('regrouping:approve', async (_event, id: string, approvedBy?: string) => {
  return approveRegroupingById(id, approvedBy);
});

/** Rejects a regrouping result. */
ipcMain.handle('regrouping:reject', async (_event, id: string, rejectedBy?: string, reason?: string) => {
  return rejectRegroupingById(id, rejectedBy, reason);
});

/** Changes a proposed regrouping FSLI. */
ipcMain.handle('regrouping:change', async (_event, id: string, newFSLIId: string, newClassification: string, reason: string, changedBy?: string) => {
  return changeRegroupingById(id, newFSLIId, newClassification, reason, changedBy);
});

/** Applies an approved regrouping. */
ipcMain.handle('regrouping:apply', async (_event, id: string, appliedBy?: string) => {
  return applyRegroupingById(id, appliedBy);
});

/** Undoes an applied regrouping. */
ipcMain.handle('regrouping:undo', async (_event, id: string, undoneBy?: string, reason?: string) => {
  return undoRegroupingById(id, undoneBy, reason);
});

/** Creates a new regrouping rule. */
ipcMain.handle('regrouping:createRule', async (_event, input: import('./electron-api').CreateRegroupingRuleInput) => {
  return createRegroupingRuleInDb(input);
});

/** Gets all regrouping rules. */
ipcMain.handle('regrouping:getRules', async (_event) => {
  return getRegroupingRulesFromDb();
});

/** Toggles auto-apply on a regrouping rule. */
ipcMain.handle('regrouping:toggleRuleAutoApply', async (_event, ruleId: string, autoApply: boolean) => {
  return toggleRegroupingRuleAutoApplyInDb(ruleId, autoApply);
});

/** Fetches audit history for a regrouping result. */
ipcMain.handle('regrouping:getAuditHistory', async (_event, regroupingId: string) => {
  return getRegroupingAuditHistoryFromDb(regroupingId);
});

// ── Phase 8: Adjustments Engine IPC Handlers ───────────────────────────────

/** Fetches adjustments workbench data for a financial year. */
ipcMain.handle('adjustments:getWorkbenchData', async (_event, financialYearId?: string, unitId?: string, typeFilter?: string, statusFilter?: string) => {
  return getAdjustmentsWorkbenchDataForYear(financialYearId, unitId, typeFilter, statusFilter);
});

/** Creates a new Adjustment in Draft status. */
ipcMain.handle('adjustments:create', async (_event, input: import('./electron-api').CreateAdjustmentInput) => {
  return createAdjustmentInDb(input);
});

/** Updates an existing Draft adjustment. */
ipcMain.handle('adjustments:update', async (_event, id: string, input: import('./electron-api').UpdateAdjustmentInput) => {
  return updateAdjustmentInDb(id, input);
});

/** Deletes a Draft adjustment. */
ipcMain.handle('adjustments:delete', async (_event, id: string) => {
  return deleteAdjustmentInDb(id);
});

/** Submits a Draft adjustment for review. */
ipcMain.handle('adjustments:submit', async (_event, id: string, submittedBy?: string) => {
  return submitAdjustmentForReviewInDb(id, submittedBy);
});

/** Approves a PendingReview adjustment. */
ipcMain.handle('adjustments:approve', async (_event, id: string, approvedBy?: string) => {
  return approveAdjustmentInDb(id, approvedBy);
});

/** Rejects a PendingReview adjustment. */
ipcMain.handle('adjustments:reject', async (_event, id: string, reason: string, rejectedBy?: string) => {
  return rejectAdjustmentInDb(id, reason, rejectedBy);
});

/** Returns an Approved adjustment back to Draft. */
ipcMain.handle('adjustments:returnToDraft', async (_event, id: string, reason: string, returnedBy?: string) => {
  return returnAdjustmentToDraftInDb(id, reason, returnedBy);
});

/** Applies an Approved adjustment. */
ipcMain.handle('adjustments:apply', async (_event, id: string, appliedBy?: string) => {
  return applyAdjustmentInDb(id, appliedBy);
});

/** Reverses an Applied adjustment. */
ipcMain.handle('adjustments:reverse', async (_event, id: string, reason: string, reversedBy?: string) => {
  return reverseAdjustmentInDb(id, reason, reversedBy);
});

/** Fetches audit history for an adjustment. */
ipcMain.handle('adjustments:getAuditHistory', async (_event, adjustmentId: string) => {
  return getAdjustmentAuditHistoryFromDb(adjustmentId);
});

/** Computes adjusted trial balance with Before, Adjustment, and After comparisons. */
ipcMain.handle('adjustments:getAdjustedTrialBalance', async (_event, financialYearId?: string, unitId?: string) => {
  return getAdjustedTrialBalanceFromDb(financialYearId, unitId);
});

/** Runs Phase 8 automated test suite. */
ipcMain.handle('adjustments:runTests', async () => {
  return runAdjustmentsEngineTests();
});

// ── Phase 9: Consolidation & Interbranch Elimination IPC Handlers ─────────

/** Fetches consolidation workbench data (FYs, units, runs, summaries). */
ipcMain.handle('consolidation:getWorkbenchData', async (_event, financialYearId?: string) => {
  return getConsolidationWorkbenchDataFromDb(financialYearId);
});

/** Creates a new consolidation run with selected units. */
ipcMain.handle('consolidation:createRun', async (_event, input: import('./electron-api').CreateConsolidationRunInput) => {
  return createConsolidationRunInDb(input);
});

/** Runs internal balance detection for a consolidation run. */
ipcMain.handle('consolidation:detectInternalBalances', async (_event, runId: string) => {
  return detectInternalBalancesInDb(runId);
});

/** Gets unit-level adjusted trial balance (read-only, Phase 7+8 data). */
ipcMain.handle('consolidation:getUnitAdjustedTrialBalance', async (_event, financialYearId: string, unitId: string) => {
  return getAdjustedTrialBalanceFromDb(financialYearId, unitId);
});

/** Gets consolidated trial balance across selected units with eliminations. */
ipcMain.handle('consolidation:getConsolidatedTrialBalance', async (_event, runId: string) => {
  return getConsolidatedTrialBalanceFromDb(runId);
});

/** Gets consolidated balance sheet preview with unmapped detection & reconciliation. */
ipcMain.handle('consolidation:getConsolidatedBalanceSheetPreview', async (_event, runId: string) => {
  return getConsolidatedBalanceSheetPreviewFromDb(runId);
});

/** Creates a manual consolidation elimination entry. */
ipcMain.handle('consolidation:createElimination', async (_event, input: import('./electron-api').CreateEliminationInput) => {
  return createEliminationInDb(input);
});

/** Updates a Draft elimination. */
ipcMain.handle('consolidation:updateElimination', async (_event, id: string, input: import('./electron-api').UpdateEliminationInput) => {
  return updateEliminationInDb(id, input);
});

/** Deletes a Draft elimination. */
ipcMain.handle('consolidation:deleteElimination', async (_event, id: string) => {
  return deleteEliminationInDb(id);
});

/** Submits a Draft elimination for review. */
ipcMain.handle('consolidation:submitElimination', async (_event, id: string, submittedBy?: string) => {
  return submitEliminationForReviewInDb(id, submittedBy);
});

/** Approves a PendingReview elimination. */
ipcMain.handle('consolidation:approveElimination', async (_event, id: string, approvedBy?: string) => {
  return approveEliminationInDb(id, approvedBy);
});

/** Rejects a PendingReview elimination with reason. */
ipcMain.handle('consolidation:rejectElimination', async (_event, id: string, reason: string, rejectedBy?: string) => {
  return rejectEliminationInDb(id, reason, rejectedBy);
});

/** Applies an Approved elimination. */
ipcMain.handle('consolidation:applyElimination', async (_event, id: string, appliedBy?: string) => {
  return applyEliminationInDb(id, appliedBy);
});

/** Reverses an Applied elimination. */
ipcMain.handle('consolidation:reverseElimination', async (_event, id: string, reason: string, reversedBy?: string) => {
  return reverseEliminationInDb(id, reason, reversedBy);
});

/** Completes a consolidation run. */
ipcMain.handle('consolidation:completeRun', async (_event, runId: string, completedBy?: string) => {
  return completeConsolidationRunInDb(runId, completedBy);
});

/** Cancels a consolidation run. */
ipcMain.handle('consolidation:cancelRun', async (_event, runId: string, cancelledBy?: string) => {
  return cancelConsolidationRunInDb(runId, cancelledBy);
});

/** Fetches audit history for a consolidation run or elimination. */
ipcMain.handle('consolidation:getAuditHistory', async (_event, runId?: string, eliminationId?: string) => {
  return getConsolidationAuditHistoryFromDb(runId, eliminationId);
});

/** Fetches elimination review data for interbranch review screen. */
ipcMain.handle('consolidation:getEliminationReviewData', async (_event, runId: string) => {
  return getEliminationReviewDataFromDb(runId);
});

/** Runs Phase 9 automated verification tests. */
ipcMain.handle('consolidation:runTests', async () => {
  return runConsolidationEngineTests();
});

// ── Phase 10: FSLI & Reporting Hierarchy Engine ─────────────────────────────

/** Fetches reporting hierarchy data. */
ipcMain.handle('reporting:getReportingHierarchyData', async (_event, financialYearId: string, options?: any) => {
  return getReportingHierarchyDataFromDb(financialYearId, options);
});

/** Fetches ledger provenance trace. */
ipcMain.handle('reporting:getLedgerProvenance', async (_event, financialYearId: string, ledgerId: string) => {
  return getLedgerProvenanceFromDb(financialYearId, ledgerId);
});

/** Saves ledger reporting override. */
ipcMain.handle('reporting:saveLedgerReportingOverride', async (_event, ledgerId: string, financialYearId: string, reportingNodeId: string, reason?: string) => {
  return saveLedgerReportingOverrideInDb(ledgerId, financialYearId, reportingNodeId, reason);
});

/** Runs Phase 10 automated verification tests. */
ipcMain.handle('reporting:runTests', async () => {
  return runReportingHierarchyEngineTests();
});

/** Lists all FSLIs with their reporting-node mapping status. */
ipcMain.handle('reporting:listFSLINodeMappings', async () => {
  return getFsliNodeMappingsFromDb();
});

/** Assigns or updates an FSLI-to-reporting-node mapping. */
ipcMain.handle('reporting:saveFSLINodeMapping', async (_event, input: any) => {
  return saveFsliNodeMappingInDb(input);
});

/** Deletes an explicit FSLI-to-reporting-node mapping. */
ipcMain.handle('reporting:deleteFSLINodeMapping', async (_event, fsliId: string, mappingCondition?: string | null) => {
  return deleteFsliNodeMappingFromDb(fsliId, mappingCondition);
});

/** Lists all available reporting node targets for mapping assignment. */
ipcMain.handle('reporting:listReportingNodeOptions', async () => {
  return getReportingNodeOptionsFromDb();
});

// ── Phase 11: Notes & Schedules Engine IPC Handlers ─────────────────────────

/** Fetches complete Phase 11 Notes & Schedules dataset (Notes 4-33). */
ipcMain.handle('notes:getNotesData', async (_event, financialYearId: string, options?: any) => {
  return getNotesDataFromDb(financialYearId, options);
});

/** Fetches ledger drill-down for a specific note line. */
ipcMain.handle('notes:getNoteDrillDown', async (_event, financialYearId: string, noteNumber: number, lineId: string) => {
  return getNoteDrillDownFromDb(financialYearId, noteNumber, lineId);
});

// ── Phase 12: Financial Statement Engine IPC Handlers ───────────────────────

/** Fetches complete Phase 12 Financial Statements dataset (BS & IE). */
ipcMain.handle('financialStatements:getData', async (_event, financialYearId: string, options?: any) => {
  return getFinancialStatementsDataFromDb(financialYearId, options);
});

/** Fetches statement-to-ledger drill-down for a specific statement line. */
ipcMain.handle('financialStatements:getDrillDown', async (_event, financialYearId: string, statementLineId: string, options?: any) => {
  return getStatementDrillDownFromDb(financialYearId, statementLineId, options);
});

/** Runs Phase 12 automated verification tests. */
ipcMain.handle('financialStatements:runTests', async () => {
  return runFinancialStatementEngineTests();
});

// ── Phase 13: Final Validation Engine IPC Handlers ───────────────────────────

/** Runs comprehensive Phase 13 Final Validation across all pipeline phases. */
ipcMain.handle('finalValidation:run', async (_event, financialYearId: string, options?: any) => {
  return runFinalValidationFromDb(financialYearId, options);
});

/** Runs Phase 13 automated verification tests. */
ipcMain.handle('finalValidation:runTests', async () => {
  return runFinalValidationEngineTests();
});

/** Exports Phase 13 Validation Report as CSV/text dataset. */
ipcMain.handle('finalValidation:exportReport', async (_event, financialYearId: string, options?: any) => {
  return exportFinalValidationReportFromDb(financialYearId, options);
});

// ── Phase 14: Export Engine IPC Handlers ─────────────────────────────────────

/** Exports authoritative Financial Statements & Notes to professional Excel or PDF. */
ipcMain.handle('exportEngine:exportReport', async (_event, options: any) => {
  return exportFinancialReportFromDb(options);
});

/** Retrieves full reporting bundle for preview before export. */
ipcMain.handle('exportEngine:getPreviewData', async (_event, financialYearId: string, options?: any) => {
  return getExportPreviewDataFromDb(financialYearId, options);
});

/** Runs Phase 14 automated verification tests. */
ipcMain.handle('exportEngine:runTests', async () => {
  return runExportEngineTests();
});

// ── Phase 15: Dashboard & Financial Reporting IPC Handlers ──────────────────

/** Fetches foundational Dashboard & Reporting overview data. */
ipcMain.handle('dashboard:getOverview', async (_event, financialYearId?: string, options?: any) => {
  return getDashboardOverviewFromDb(financialYearId, options);
});

/** Fetches authoritative Phase 15.2 Executive Financial Summary. */
ipcMain.handle('dashboard:getExecutiveSummary', async (_event, financialYearId: string, options?: any) => {
  return getExecutiveFinancialSummaryFromDb(financialYearId, options);
});

/** Runs Phase 15.1 automated verification tests. */
ipcMain.handle('dashboard:runTests', async () => {
  return runDashboardFoundationTestsFromDb();
});

/** Runs Phase 15.2 automated verification tests. */
ipcMain.handle('dashboard:runExecutiveTests', async () => {
  return runDashboardExecutiveTestsFromDb();
});

/** Fetches authoritative Phase 15.3 Income & Expenditure Dashboard data. */
ipcMain.handle('dashboard:getIncomeExpenditureData', async (_event, financialYearId: string, options?: any) => {
  return getIncomeExpenditureDashboardDataFromDb(financialYearId, options);
});

/** Runs Phase 15.3 automated verification tests. */
ipcMain.handle('dashboard:runIncomeExpenditureTests', async () => {
  return runIncomeExpenditureTestsFromDb();
});

/** Fetches authoritative Phase 15.4 Balance Sheet Dashboard data. */
ipcMain.handle('dashboard:getBalanceSheetData', async (_event, financialYearId: string, options?: any) => {
  return getBalanceSheetDashboardDataFromDb(financialYearId, options);
});

/** Runs Phase 15.4 automated verification tests. */
ipcMain.handle('dashboard:runBalanceSheetTests', async () => {
  return runBalanceSheetDashboardTestsFromDb();
});

/** Fetches authoritative Phase 15.5 CY/PY Comparative Reporting data. */
ipcMain.handle('dashboard:getComparativeReportingData', async (_event, financialYearId: string, options?: any) => {
  return getComparativeReportingDataFromDb(financialYearId, options);
});

/** Runs Phase 15.5 CY/PY Comparative Reporting automated tests. */
ipcMain.handle('dashboard:runComparativeReportingTests', async () => {
  return runComparativeReportingTestsFromDb();
});

/** Fetches authoritative Phase 15.6 Unit-wise & Consolidated Reporting data. */
ipcMain.handle('dashboard:getUnitConsolidatedReportingData', async (_event, financialYearId: string, options?: any) => {
  return getUnitConsolidatedReportingDataFromDb(financialYearId, options);
});

/** Runs Phase 15.6 Unit-wise & Consolidated Reporting automated tests. */
ipcMain.handle('dashboard:runUnitConsolidatedReportingTests', async () => {
  return runUnitConsolidatedReportingTestsFromDb();
});

/** Fetches authoritative Phase 15.7 Branch/Division Reconciliation Dashboard data. */
ipcMain.handle('dashboard:getBranchDivisionReconciliation', async (_event, financialYearId?: string, options?: any) => {
  return getBranchDivisionReconciliationDashboardDataFromDb(financialYearId, options);
});

/** Runs Phase 15.7 Branch/Division Reconciliation Dashboard automated tests. */
ipcMain.handle('dashboard:runBranchDivisionReconciliationTests', async () => {
  return runBranchDivisionReconciliationTestsFromDb();
});

/** Fetches authoritative Phase 15.8 Validation Dashboard data. */
ipcMain.handle('dashboard:getValidationDashboardData', async (_event, financialYearId?: string, options?: any) => {
  return getValidationDashboardDataFromDb(financialYearId, options);
});

/** Runs Phase 15.8 Validation Dashboard automated tests. */
ipcMain.handle('dashboard:runValidationDashboardTests', async () => {
  return runValidationDashboardTestsFromDb();
});

// ── Phase 15.9: Drilldown Reporting Module IPC ──────────────────────────────
/** Fetches end-to-end multi-tier drilldown dataset for KPI, Statement Line, Note, Node, FSLI, or Ledger. */
ipcMain.handle('dashboard:getFinancialDrilldown', async (_event, request: any) => {
  return getFinancialDrilldownFromDb(request);
});

/** Runs Phase 15.9 Drilldown Reporting Module automated verification tests. */
ipcMain.handle('dashboard:runDrilldownTests', async () => {
  return runDrilldownTestsFromDb();
});

// ── Phase 15.10: Report Catalogue / Reporting Centre IPC ────────────────────
/** Runs Phase 15.10 Report Catalogue automated verification tests. */
ipcMain.handle('dashboard:runReportCatalogueTests', async () => {
  return runReportCatalogueTests();
});

// ── Unified Financial Year Configuration IPC Handlers ───────────────────────
/** Fetches the configured CY/PY selection for an entity. */
ipcMain.handle('appConfig:getFinancialYearConfig', async (_event, entityId?: string) => {
  return getFinancialYearConfig(entityId);
});

/** Persists the configured CY/PY selection for an entity. */
ipcMain.handle('appConfig:setFinancialYearConfig', async (_event, currentFinancialYearId: string, previousFinancialYearId?: string | null, entityId?: string) => {
  return setFinancialYearConfig(currentFinancialYearId, previousFinancialYearId, entityId);
});








