/**
 * Versions saved before a field of the card appeared: they read with SNAPSHOT_DEFAULTS (so the history never shows
 * the field as «changed»), and remember which fields were filled in that way — the card on a past date takes those
 * from the live card instead (employeeFromSnapshot).
 */
import type { EmployeeSnapshot, SnapshotField } from '../../../shared/interfaces/employee-version.interface.js';
import { SNAPSHOT_DEFAULTS } from '../employee-versions.constants.js';

/** Snapshot as read → the fields it lacked when stored. Weak: dropped together with the snapshot, never serialized. */
const lacking = new WeakMap<EmployeeSnapshot, SnapshotField[]>();

/** A stored snapshot with SNAPSHOT_DEFAULTS for the fields it lacks (remembered for snapshotLacked). */
export function withSnapshotDefaults(stored: EmployeeSnapshot): EmployeeSnapshot {
  const missing = (Object.keys(SNAPSHOT_DEFAULTS) as SnapshotField[]).filter((key) => !(key in stored));
  const snapshot = { ...SNAPSHOT_DEFAULTS, ...stored } as EmployeeSnapshot;
  if (missing.length) lacking.set(snapshot, missing);
  return snapshot;
}

/** The fields of SNAPSHOT_DEFAULTS the snapshot did not have when it was stored (saved before they appeared). */
export function snapshotLacked(snapshot: EmployeeSnapshot): SnapshotField[] {
  return lacking.get(snapshot) ?? [];
}
