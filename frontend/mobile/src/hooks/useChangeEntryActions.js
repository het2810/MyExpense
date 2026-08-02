import { useCallback, useEffect, useState } from 'react';
import * as splitsApi from '../api/splitsApi';
import { isApiError } from '../api/apiError';
import { useTransactionsStore } from '../store/useTransactionsStore';
import { useActivitiesStore } from '../store/useActivitiesStore';
import { useSplitExpenseSave } from './useSplitExpenseSave';

const KINDS = ['transaction', 'split_expense', 'settlement'];

/**
 * What Change Detail can do with the thing a change-log entry is about —
 * docs/decisions/0031-restore-from-activity-log.md §1 (Project Owner,
 * 2026-11-29: from the Activity log an expense can be edited, restored if it
 * was deleted, and a settlement revoked or restored).
 *
 * The entry is history; what can be done depends on the row **now**:
 *
 * - `transaction` — `GET /transactions/{id}`: `200` → `live` (Edit), `404` →
 *   `deleted` (Restore).
 * - `split_expense` — `GET /split-expenses/{id}`, same mapping; `live` also
 *   carries the split so Edit can open Split Expense Detail with its target.
 * - `settlement` — `GET /splits/settlements/{id}` (ADR 0031 §6), which
 *   returns a revoked one too: `deletedAt` → `deleted` (Restore), else `live`
 *   (Revoke). Readable by anyone involved, so the other party gets the same
 *   buttons as whoever recorded it.
 *
 * Any other read failure is `unknown`, which shows no action rather than a
 * wrong one.
 *
 * @param {object | null} entry A ChangeLogEntryResponse, or Change Detail's
 *   `subject` (`{ entityType, entityId }`) when opened from another member's
 *   activity row.
 * @returns {{ kind: 'transaction' | 'split_expense' | 'settlement' | null,
 *   status: 'none' | 'checking' | 'live' | 'deleted' | 'unknown',
 *   splitExpense: object | null, isWorking: boolean, error: string | null,
 *   restore: () => Promise<boolean>, revoke: () => Promise<boolean> }}
 */
export function useChangeEntryActions(entry) {
  const refreshTransaction = useTransactionsStore((state) => state.refreshTransaction);
  const restoreTransaction = useTransactionsStore((state) => state.restoreTransaction);
  const loadActivities = useActivitiesStore((state) => state.loadActivities);
  const { restoreSplitExpense, revokeSettlement, restoreSettlement } = useSplitExpenseSave();

  const kind = KINDS.includes(entry?.entityType) ? entry.entityType : null;
  const entityId = kind ? entry.entityId : null;
  const [status, setStatus] = useState('none');
  const [splitExpense, setSplitExpense] = useState(null);
  const [settlement, setSettlement] = useState(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState(null);

  const check = useCallback(async () => {
    if (kind === 'settlement') {
      try {
        const found = await splitsApi.getSettlement(entityId);
        return { status: found.deletedAt ? 'deleted' : 'live', splitExpense: null, settlement: found };
      } catch (readError) {
        // Not involved (or never existed): no action.
        return { status: 'unknown', splitExpense: null, settlement: null };
      }
    }
    if (kind === 'transaction') {
      const result = await refreshTransaction(entityId);
      if (result.success) {
        return { status: 'live', splitExpense: null };
      }
      return { status: result.notFound ? 'deleted' : 'unknown', splitExpense: null };
    }
    try {
      const split = await splitsApi.getSplitExpense(entityId);
      return { status: 'live', splitExpense: split };
    } catch (readError) {
      const gone = isApiError(readError) && readError.code === 'SPLIT_EXPENSE_NOT_FOUND';
      return { status: gone ? 'deleted' : 'unknown', splitExpense: null };
    }
  }, [kind, entityId, refreshTransaction]);

  useEffect(() => {
    if (!kind) {
      setStatus('none');
      return undefined;
    }
    let isCurrent = true;
    setStatus('checking');
    check().then((result) => {
      if (isCurrent) {
        setStatus(result.status);
        setSplitExpense(result.splitExpense);
        setSettlement(result.settlement ?? null);
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [kind, check]);

  const run = useCallback(
    async (write) => {
      if (!kind || isWorking) {
        return false;
      }
      setIsWorking(true);
      setError(null);
      const result = await write();
      if (!result.success) {
        setIsWorking(false);
        setError(result.error);
        return false;
      }
      // Re-read so the buttons match the row (and Edit has a split's target).
      const after = await check();
      setStatus(after.status);
      setSplitExpense(after.splitExpense);
      setSettlement(after.settlement ?? null);
      setIsWorking(false);
      // Each of these writes logs its own activity.
      loadActivities({ force: true });
      return true;
    },
    [kind, isWorking, check, loadActivities],
  );

  const restore = useCallback(
    () =>
      run(() => {
        if (kind === 'transaction') {
          return restoreTransaction(entityId);
        }
        if (kind === 'split_expense') {
          return restoreSplitExpense(entityId);
        }
        return restoreSettlement(settlement);
      }),
    [run, kind, entityId, restoreTransaction, restoreSplitExpense, restoreSettlement, settlement],
  );

  const revoke = useCallback(
    () => run(() => revokeSettlement(settlement)),
    [run, revokeSettlement, settlement],
  );

  return { kind, status, splitExpense, settlement, isWorking, error, restore, revoke };
}
