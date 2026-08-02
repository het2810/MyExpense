import { useCallback } from 'react';
import { useSplitExpensesStore } from '../store/useSplitExpensesStore';
import { useGroupsStore } from '../store/useGroupsStore';
import { useIndividualSplitsStore } from '../store/useIndividualSplitsStore';
import { useTransactionsStore } from '../store/useTransactionsStore';
import { useSplitFeedStore } from '../store/useSplitFeedStore';
import * as splitsApi from '../api/splitsApi';
import { getErrorMessage, isSessionTerminalError } from '../api/errorMessages';
import { estimateSplitBalanceEffects } from '../utils/splitEstimates';
import { getCurrentTimeString } from '../utils/dateDisplay';
import {
  buildSplitExpenseUpdateRequest,
  findLinkedTransaction,
  projectSplitExpenseEdit,
} from '../utils/splitEdit';
import { resolveSplitExpenseCounterparts } from '../utils/splitParticipants';
import { getOps, isUnsynced } from '../offline/outbox';
import { selectActiveOps } from '../offline/overlays/activeOps';
import { overlayTransactions } from '../offline/overlays/transactions';
import { useUserIdentity } from './useUserIdentity';

/**
 * The id of the viewer's linked transaction for a split, read at the moment
 * an edit or delete is issued — docs/decisions/0030-auto-add-split-shares-setting.md
 * §11.2. Read from the rows as screens see them (snapshot + queued writes,
 * the same view `useTransactionsView` renders), so a personal row that is
 * itself still queued is found too. Read imperatively rather than subscribed,
 * so the screens using this hook do not re-render on every transaction
 * change.
 *
 * @param {string} splitExpenseId
 * @returns {string | null}
 */
function findViewerLinkedTransactionId(splitExpenseId) {
  const { transactions, fetchStartedAt } = useTransactionsStore.getState();
  const visibleRows = overlayTransactions(
    transactions,
    selectActiveOps(getOps(), 'transactions', fetchStartedAt),
  );
  return findLinkedTransaction(visibleRows, splitExpenseId)?.id ?? null;
}

/**
 * @param {object} splitValues
 * @param {boolean} addToPersonalExpenses
 * @param {number} yourShare
 * @returns {object}
 */
function buildOfflinePreview(splitValues, addToPersonalExpenses, yourShare) {
  const effects = estimateSplitBalanceEffects(splitValues);
  const categorySnapshot = splitValues.categorySnapshot ?? null;
  return {
    ...effects,
    categorySnapshot,
    personalRow: addToPersonalExpenses
      ? {
          title: splitValues.title,
          amount: yourShare,
          type: 'expense',
          scope: splitValues.splitMode === 'group' ? 'group' : 'personal',
          groupId: splitValues.splitMode === 'group' ? splitValues.groupId : null,
          txnDate: splitValues.splitDate,
          txnTime: getCurrentTimeString(),
          categoryId: splitValues.categoryId ?? null,
          categoryName: categorySnapshot?.categoryName ?? 'Misc',
          parentCategoryName: null,
          categoryIconName: categorySnapshot?.categoryIconName ?? null,
          categoryGlyph: categorySnapshot?.categoryGlyph ?? 'M',
          categoryTone: 'neutral',
          // ADR 0029 §7.6: the server writes the consumption share as `cash`
          // (`SPLIT_TRANSACTION_PAYMENT_MODE`); Dashboard counts it as Split
          // whatever its mode.
          paymentMode: 'cash',
          paymentMethodId: null,
          paymentMethodName: null,
          paymentAllocations: [],
          notes: null,
          receiptPublicId: null,
          version: 0,
        }
      : null,
  };
}

/**
 * The save sequence behind Split Add Expense's checkmark: the split expense,
 * then the balance refresh, then (when "add to my expenses" was ticked) pulling
 * the server-created personal transaction into the Dashboard list.
 *
 * **The personal transaction is written by the SERVER**, in the same database
 * transaction as the split (§9.1 step 3, `addToPersonalExpenses: true`). That
 * replaced the old client-side `POST /transactions`, which existed only while
 * the backend refused group-scoped transaction writes (`403
 * NOT_GROUP_MEMBER`, since fixed). The server-side write:
 * - is atomic with the split — no "split failed but your expense was saved"
 *   partial state any more;
 * - links the rows (`transactions.split_expense_id`), so the Dashboard shows a
 *   SPLIT tag instead of a misleading "Cash" payment mode;
 * - records the caller's CONSUMPTION share, never what they paid (ADR 0025 §7).
 *
 * Kept out of the screen because the order of these steps is the feature
 * (constitution §8).
 */
export function useSplitExpenseSave() {
  const createSplitExpense = useSplitExpensesStore((state) => state.createSplitExpense);
  const isSaving = useSplitExpensesStore((state) => state.isSaving);
  const reloadGroup = useGroupsStore((state) => state.reloadGroup);
  const loadIndividualBalances = useIndividualSplitsStore(
    (state) => state.loadIndividualBalances,
  );
  const adoptCreatedTransaction = useTransactionsStore(
    (state) => state.adoptCreatedTransaction,
  );

  const saveSplitExpense = useCallback(
    /**
     * @param {{
     *   title: string,
     *   categoryId: string | null,
     *   splitDate: string,
     *   amount: number,
     *   splitMode: 'individual' | 'group',
     *   groupId: string | null,
     *   individualCounterpartContactIds: string[] | null,
     *   splitConfig: object,
     *   participants: object[],
     *   addToExpenses: boolean,
     *   yourShare: number,
     * }} values
     * @returns {Promise<{ success: boolean, splitExpense: object | null,
     *   personalTransactionId: string | null, error: string | null }>}
     */
    async (values) => {
      const { addToExpenses, yourShare, ...splitValues } = values;
      const addToPersonalExpenses = addToExpenses && yourShare > 0;

      const result = await createSplitExpense({
        ...splitValues,
        addToPersonalExpenses,
        // Display-only inputs for the queued-write path's estimates and the
        // overlay's personal row (ADR 0027 §8.8). Ignored by the request
        // builder, so the direct-call body is unchanged.
        offline: buildOfflinePreview(splitValues, addToPersonalExpenses, yourShare),
      });

      if (!result.success) {
        return {
          success: false,
          splitExpense: null,
          personalTransactionId: null,
          error: result.error,
        };
      }

      const { splitExpense } = result;
      if (result.pending) {
        // Queued (OFFLINE_WRITES_ENABLED): nothing to re-read yet. The overlay
        // shows the split, the personal row and the balance estimates; the
        // engine's pull replaces them with server truth after the flush.
        return {
          success: true,
          splitExpense,
          personalTransactionId: splitExpense?.personalTransactionId ?? null,
          error: null,
        };
      }
      if (splitExpense.groupId) {
        await reloadGroup(splitExpense.groupId);
      } else {
        await loadIndividualBalances({ force: true });
      }
      if (splitExpense.personalTransactionId) {
        await adoptCreatedTransaction(splitExpense.personalTransactionId);
      }

      return {
        success: true,
        splitExpense,
        personalTransactionId: splitExpense.personalTransactionId ?? null,
        error: null,
      };
    },
    [createSplitExpense, reloadGroup, loadIndividualBalances, adoptCreatedTransaction],
  );

  const updateInStore = useSplitExpensesStore((state) => state.updateSplitExpense);
  const deleteInStore = useSplitExpensesStore((state) => state.deleteSplitExpense);
  const loadFeed = useSplitFeedStore((state) => state.loadFeed);
  const loadTransactions = useTransactionsStore((state) => state.loadTransactions);
  const { userId } = useUserIdentity();

  /**
   * After a direct (non-queued) edit or delete: everything it moved is
   * re-read, never adjusted locally (ADR 0023 §1) — the balance, the feeds
   * that hold the split, and the viewer's linked transaction (§5; the
   * creator's personal row or, ADR 0030, a member's auto-added share).
   */
  const refreshAfterLedgerWrite = useCallback(
    async (splitExpense, linkedTransactionId) => {
      if (splitExpense.splitMode === 'group') {
        await reloadGroup(splitExpense.groupId);
        loadFeed({ groupId: splitExpense.groupId }, { force: true });
      } else {
        await loadIndividualBalances({ force: true });
        resolveSplitExpenseCounterparts(splitExpense).forEach((counterpart) => {
          if (counterpart.individualBalanceId) {
            loadFeed({ individualBalanceId: counterpart.individualBalanceId }, { force: true });
          }
        });
      }
      if (linkedTransactionId || splitExpense.personalTransactionId) {
        loadTransactions({ force: true });
      }
    },
    [reloadGroup, loadIndividualBalances, loadFeed, loadTransactions],
  );

  const updateSplitExpense = useCallback(
    /**
     * Split Add Expense's save in edit mode (ADR 0028 §11.5).
     *
     * @param {{ splitExpense: object, title: string, categoryId: string | null,
     *   categorySnapshot: object | null, splitDate: string, amount: number,
     *   splitConfig: object, participants: object[] }} values
     * @returns {Promise<{ success: boolean, error: string | null }>}
     */
    async ({ splitExpense, categorySnapshot, ...formValues }) => {
      let body;
      let after;
      try {
        body = buildSplitExpenseUpdateRequest(formValues, splitExpense);
        after = projectSplitExpenseEdit(
          splitExpense,
          body,
          formValues.participants,
          body.categoryId ? categorySnapshot : null,
        );
      } catch (error) {
        return { success: false, error: getErrorMessage(error) };
      }
      const linkedTransactionId = findViewerLinkedTransactionId(splitExpense.id);
      const result = await updateInStore(splitExpense.id, {
        splitExpense,
        body,
        after,
        currentUserId: userId,
        linkedTransactionId,
      });
      if (result.success && !result.pending) {
        await refreshAfterLedgerWrite(splitExpense, linkedTransactionId);
      }
      return { success: result.success, error: result.error };
    },
    [updateInStore, refreshAfterLedgerWrite, userId],
  );

  const deleteSplitExpense = useCallback(
    /**
     * Split Expense Detail's Delete (ADR 0028 §11.6).
     *
     * @param {object} splitExpense
     * @returns {Promise<{ success: boolean, error: string | null }>}
     */
    async (splitExpense) => {
      const linkedTransactionId = findViewerLinkedTransactionId(splitExpense.id);
      const result = await deleteInStore(splitExpense.id, {
        splitExpense,
        currentUserId: userId,
        linkedTransactionId,
      });
      if (result.success && !result.pending) {
        await refreshAfterLedgerWrite(splitExpense, linkedTransactionId);
      }
      return { success: result.success, error: result.error };
    },
    [deleteInStore, refreshAfterLedgerWrite, userId],
  );

  const restoreSplitExpense = useCallback(
    /**
     * Change Detail's Restore (docs/decisions/0031-restore-from-activity-log.md
     * §3). **Online only, never queued** — the same reasons as the transaction
     * restore — and it waits while this split still has unsynced ops (a queued
     * delete, most likely). Everything it moved is re-read, never adjusted
     * locally (ADR 0023 §1): balances, the feeds that hold it, and the
     * transactions list (the linked rows it brought back).
     *
     * @param {string} splitExpenseId
     * @returns {Promise<{ success: boolean, error: string | null }>}
     */
    async (splitExpenseId) => {
      if (getOps().some((op) => op.entityId === splitExpenseId && isUnsynced(op))) {
        return {
          success: false,
          error: 'This expense still has changes waiting to sync. Try again once they have synced.',
        };
      }
      let restored;
      try {
        restored = await splitsApi.restoreSplitExpense(splitExpenseId);
      } catch (error) {
        return { success: false, error: isSessionTerminalError(error) ? null : getErrorMessage(error) };
      }
      await refreshAfterLedgerWrite(restored, null);
      loadTransactions({ force: true });
      return { success: true, error: null };
    },
    [refreshAfterLedgerWrite, loadTransactions],
  );

  /** Re-reads what a settlement revoke/restore moved: its target's balance and feed. */
  const refreshSettlementTarget = useCallback(
    async (settlement) => {
      if (settlement.groupId) {
        await reloadGroup(settlement.groupId);
        loadFeed({ groupId: settlement.groupId }, { force: true });
      } else {
        await loadIndividualBalances({ force: true });
        loadFeed({ individualBalanceId: settlement.individualBalanceId }, { force: true });
      }
    },
    [reloadGroup, loadIndividualBalances, loadFeed],
  );

  const changeSettlement = useCallback(
    /**
     * Revoke or restore a settlement (docs/decisions/0031-restore-from-activity-log.md
     * §4). Online only, never queued, and it waits while the settlement's own
     * create is still unsynced. A `404` on revoke means already revoked —
     * the outcome the user asked for.
     *
     * @param {object} settlement A feed item's `settlement`.
     * @param {boolean} revoke
     * @returns {Promise<{ success: boolean, error: string | null }>}
     */
    async (settlement, revoke) => {
      if (getOps().some((op) => op.entityId === settlement.id && isUnsynced(op))) {
        return {
          success: false,
          error: 'This settlement is still waiting to sync. Try again once it has synced.',
        };
      }
      try {
        if (revoke) {
          await splitsApi.revokeSettlement(settlement.id);
        } else {
          await splitsApi.restoreSettlement(settlement.id);
        }
      } catch (error) {
        const alreadyGone = revoke && error?.code === 'SETTLEMENT_NOT_FOUND';
        if (!alreadyGone) {
          return { success: false, error: isSessionTerminalError(error) ? null : getErrorMessage(error) };
        }
      }
      await refreshSettlementTarget(settlement);
      return { success: true, error: null };
    },
    [refreshSettlementTarget],
  );

  const revokeSettlement = useCallback((settlement) => changeSettlement(settlement, true), [changeSettlement]);
  const restoreSettlement = useCallback((settlement) => changeSettlement(settlement, false), [changeSettlement]);

  return {
    saveSplitExpense,
    updateSplitExpense,
    deleteSplitExpense,
    restoreSplitExpense,
    revokeSettlement,
    restoreSettlement,
    isSaving,
  };
}
