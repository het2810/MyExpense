import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSplitFeedStore } from '../store/useSplitFeedStore';
import { overlaySplitFeed } from '../offline/overlays/splitFeed';
import { groupSplitFeedByDay } from '../utils/transactionDayGroups';
import { findSettledCutoffIndex, toFeedTargetKey } from '../utils/splitFeed';
import { useActiveOps } from './useActiveOps';
import { useUserIdentity } from './useUserIdentity';

const EMPTY_ITEMS = [];
const NOOP = () => {};
const PENDING_PAIR_PREFIX = 'pending-contact:';

/**
 * One group's or one pair's feed for Split Detail —
 * docs/decisions/0028-split-expense-edit-delete-feeds-and-balance-copy.md
 * §7.7/§11.2: the cached snapshot, queued ops overlaid (with this target's own
 * `fetchStartedAt`), then month sections. **This hook is the load trigger.**
 *
 * A pair created offline (`pending-contact:{id}`) has no server feed yet, so
 * only its queued items are shown.
 *
 * Settled history (`findSettledCutoffIndex`) is left out of `sections` until
 * `showSettled()` — the "All expenses before this date have been settled up"
 * footer. While it is collapsed, `loadMore` stops paging: older pages would
 * only add hidden rows. `items` is always the whole feed.
 *
 * @param {{ groupId?: string | null, individualBalanceId?: string | null,
 *   counterpartContactId?: string | null, viewerBalance?: number | null }} target
 *   `viewerBalance` is the viewer's balance now (positive = owed).
 * @returns {{ items: object[], sections: Array<{ key: string, title: string, data: object[] }>,
 *   hasLoaded: boolean, isLoading: boolean, isLoadingMore: boolean,
 *   loadError: string | null, hasMore: boolean, reload: () => void, loadMore: () => void,
 *   hiddenSettledCount: number, showSettled: () => void }}
 */
export function useSplitFeedView({
  groupId = null,
  individualBalanceId = null,
  counterpartContactId = null,
  viewerBalance = null,
}) {
  const targetKey = toFeedTargetKey({ groupId, individualBalanceId });
  const entry = useSplitFeedStore((state) => (targetKey ? state.targets[targetKey] : null));
  const status = useSplitFeedStore((state) => (targetKey ? state.status[targetKey] : null));
  const loadFeed = useSplitFeedStore((state) => state.loadFeed);
  const loadMoreFeed = useSplitFeedStore((state) => state.loadMoreFeed);
  const ops = useActiveOps('splitFeed', entry?.fetchStartedAt ?? null);
  const { userId, fullName } = useUserIdentity();

  const isPendingPair = Boolean(individualBalanceId?.startsWith(PENDING_PAIR_PREFIX));

  useEffect(() => {
    if (!isPendingPair) {
      loadFeed({ groupId, individualBalanceId });
    }
  }, [loadFeed, groupId, individualBalanceId, isPendingPair]);

  const reload = useCallback(() => {
    loadFeed({ groupId, individualBalanceId }, { force: true });
  }, [loadFeed, groupId, individualBalanceId]);

  const loadMore = useCallback(() => {
    loadMoreFeed({ groupId, individualBalanceId });
  }, [loadMoreFeed, groupId, individualBalanceId]);

  const snapshotItems = entry?.items ?? EMPTY_ITEMS;
  const items = useMemo(
    () =>
      overlaySplitFeed(
        snapshotItems,
        ops,
        { groupId, individualBalanceId, counterpartContactId },
        { currentUserId: userId, currentUserName: fullName },
      ),
    [snapshotItems, ops, groupId, individualBalanceId, counterpartContactId, userId, fullName],
  );

  const [isSettledShown, setIsSettledShown] = useState(false);
  useEffect(() => {
    setIsSettledShown(false);
  }, [targetKey]);
  const showSettled = useCallback(() => setIsSettledShown(true), []);

  const cutoffIndex = useMemo(
    () =>
      isSettledShown
        ? -1
        : findSettledCutoffIndex(items, { groupId, individualBalanceId }, userId, viewerBalance),
    [isSettledShown, items, groupId, individualBalanceId, userId, viewerBalance],
  );
  const hiddenSettledCount = cutoffIndex === -1 ? 0 : items.length - cutoffIndex;
  const sections = useMemo(
    () => groupSplitFeedByDay(cutoffIndex === -1 ? items : items.slice(0, cutoffIndex)),
    [items, cutoffIndex],
  );
  const pageOlder = cutoffIndex === -1 ? loadMore : NOOP;

  return {
    items,
    sections,
    hasLoaded: isPendingPair || Boolean(entry),
    isLoading: Boolean(status?.isLoading),
    isLoadingMore: Boolean(status?.isLoadingMore),
    loadError: status?.loadError ?? null,
    hasMore: Boolean(entry) && entry.page + 1 < entry.totalPages,
    reload,
    loadMore: pageOlder,
    hiddenSettledCount,
    showSettled,
  };
}
