/**
 * Database reset-on-reinstall support.
 *
 * Packaging: Electron Forge + Squirrel.Windows (MakerSquirrel → Setup.exe).
 * Squirrel's uninstaller only removes the program folder
 * (%LOCALAPPDATA%\accounting-app). The SQLite database lives in the Electron
 * userData folder (%APPDATA%\accounting-app) and is NOT removed by Squirrel.
 *
 * Mechanism:
 *   1. When Squirrel runs the app with `--squirrel-uninstall`, main.ts calls
 *      {@link scheduleDatabaseResetOnUninstall}. It writes a small marker file
 *      in userData and then tries to delete the database files right away.
 *   2. On every normal launch, before the database is opened, main.ts calls
 *      {@link applyPendingDatabaseReset}. If the marker exists (i.e. the app
 *      was uninstalled since it last ran), the database files are deleted and
 *      initDatabase() then creates and seeds a fresh database. If there is no
 *      marker, nothing happens, so ordinary launches keep the existing data.
 *
 * The marker makes the reset reliable even if the immediate deletion during
 * uninstall fails (e.g. the file was locked, or the hook timed out).
 *
 * Only the files listed in {@link getDatabaseFilePaths} and the marker itself
 * are ever deleted. Nothing else in userData is touched.
 *
 * This module intentionally has no Electron dependency so it can be tested
 * with plain directories.
 */
import fs from 'node:fs';
import path from 'node:path';

/** File name of the application database inside userData (see database.ts). */
export const DATABASE_FILE_NAME = 'accounting.db';

/** Marker file that signals "delete the database before next open". */
export const DATABASE_RESET_MARKER = '.database-reset-pending';

/** SQLite sidecar suffixes that belong to the database file. */
const SQLITE_SIDECAR_SUFFIXES = ['-wal', '-shm', '-journal'];

export interface DatabaseResetResult {
  /** True if a reset was requested (marker present) and attempted. */
  attempted: boolean;
  /** True if all database files are gone and the marker was cleared. */
  completed: boolean;
  deleted: string[];
  failed: Array<{ file: string; error: string }>;
}

/** Main database file followed by its SQLite sidecar files. */
export function getDatabaseFilePaths(userDataDir: string): string[] {
  const main = path.join(userDataDir, DATABASE_FILE_NAME);
  return [main, ...SQLITE_SIDECAR_SUFFIXES.map((s) => main + s)];
}

export function getResetMarkerPath(userDataDir: string): string {
  return path.join(userDataDir, DATABASE_RESET_MARKER);
}

export function isDatabaseResetPending(userDataDir: string): boolean {
  return fs.existsSync(getResetMarkerPath(userDataDir));
}

/** Writes the reset marker (creates userData if needed). */
export function markDatabaseForReset(userDataDir: string, reason: string): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(
    getResetMarkerPath(userDataDir),
    JSON.stringify({ reason, requestedAt: new Date().toISOString() }, null, 2),
    'utf8',
  );
}

/**
 * Deletes the database and its sidecar files.
 *
 * The main file is deleted first. If that fails (e.g. it is locked by a
 * running instance), the sidecars are deliberately left alone: deleting the
 * -wal file of a live database would lose committed transactions.
 */
export function deleteDatabaseFiles(userDataDir: string): Pick<DatabaseResetResult, 'deleted' | 'failed'> {
  const deleted: string[] = [];
  const failed: Array<{ file: string; error: string }> = [];
  const [mainFile, ...sidecars] = getDatabaseFilePaths(userDataDir);

  const tryDelete = (file: string): boolean => {
    if (!fs.existsSync(file)) return true;
    try {
      fs.rmSync(file, { force: true });
      deleted.push(file);
      return true;
    } catch (err) {
      failed.push({ file, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  };

  if (!tryDelete(mainFile)) {
    return { deleted, failed };
  }
  for (const file of sidecars) {
    tryDelete(file);
  }
  return { deleted, failed };
}

/**
 * If a reset is pending, deletes the database files and clears the marker.
 * Must be called while the database is closed. No-op when no marker exists.
 */
export function applyPendingDatabaseReset(userDataDir: string): DatabaseResetResult {
  if (!isDatabaseResetPending(userDataDir)) {
    return { attempted: false, completed: false, deleted: [], failed: [] };
  }

  const { deleted, failed } = deleteDatabaseFiles(userDataDir);
  const completed = failed.length === 0;
  if (completed) {
    // Clear the marker only once every database file is gone, so a failed
    // attempt is retried on the next launch.
    fs.rmSync(getResetMarkerPath(userDataDir), { force: true });
  }
  return { attempted: true, completed, deleted, failed };
}

/**
 * Called from the Squirrel `--squirrel-uninstall` hook. Records the reset
 * request first (fast, durable), then tries to delete immediately.
 */
export function scheduleDatabaseResetOnUninstall(userDataDir: string): DatabaseResetResult {
  markDatabaseForReset(userDataDir, 'squirrel-uninstall');
  return applyPendingDatabaseReset(userDataDir);
}
