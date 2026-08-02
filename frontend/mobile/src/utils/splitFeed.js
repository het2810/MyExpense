import {
  describeOtherCounterparts,
  findCallerPaid,
  findCallerShare,
  findPairEffect,
} from './splitParticipants';
import {
  feedStatusText,
  feedStatusTone,
  legacySettlementTitle,
  payersLine,
  restoredMarker,
  revokedLine,
  settlementTitle,
  tombstoneLine,
} from './balanceCopy';
import { formatCategoryPath } from './categories';

/**
 * The split feeds' client-side rules —
 * docs/decisions/0028-split-expense-edit-delete-feeds-and-balance-copy.md §7.
 *
 * The server sends no viewer status (§7.5): it is derived here, once, from the
 * data each item carries. The offline overlay feeds the same items through the
 * same function, so a queued edit reads exactly as the server's answer will.
 *
 * Pure JS, no React Native import (§14).
 */

/**
 * @param {number} value
 * @returns {number}
 */
function roundToPaise(value) {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * A feed item's identity for de-duplication (§7.2: offset pagination can
 * repeat an item across pages, never skip one).
 *
 * @param {{ itemType: string, id: string }} item
 * @returns {string}
 */
export function feedItemKey(item) {
  return `${item.itemType}:${item.id}`;
}

/**
 * Appends a later page to the held items, dropping any item already held.
 *
 * @param {object[]} heldItems
 * @param {object[]} pageItems
 * @returns {object[]}
 */
export function appendFeedPage(heldItems, pageItems) {
  const seen = new Set(heldItems.map(feedItemKey));
  const additions = pageItems.filter((item) => !seen.has(feedItemKey(item)));
  return additions.length === 0 ? heldItems : [...heldItems, ...additions];
}

/**
 * The cache key of one feed target (§7.7).
 *
 * @param {{ groupId?: string | null, individualBalanceId?: string | null }} target
 * @returns {string | null}
 */
export function toFeedTargetKey(target) {
  if (target?.groupId) {
    return `group:${target.groupId}`;
  }
  if (target?.individualBalanceId) {
    return `pair:${target.individualBalanceId}`;
  }
  return null;
}

/**
 * Whether the viewer appears in a split as a payer or a participant.
 *
 * @param {object} splitExpense
 * @param {string} currentUserId
 * @returns {boolean}
 */
function isViewerInvolved(splitExpense, currentUserId) {
  if (!currentUserId) {
    return false;
  }
  const isPayer = (splitExpense.payers ?? []).some((payer) => payer.payerUserId === currentUserId);
  const isParticipant = (splitExpense.participants ?? []).some(
    (participant) => participant.participantUserId === currentUserId,
  );
  return isPayer || isParticipant;
}

/**
 * §7.8's table.
 *
 * | Item              | Status                                       |
 * |-------------------|----------------------------------------------|
 * | deleted split     | `deleted`                                    |
 * | group split       | `lent` / `borrowed` / `no_balance` / `not_involved` |
 * | pair split        | `owed` / `owe` / `no_balance`                |
 * | settlement        | `paid` / `received` / `not_involved`         |
 * | legacy settlement | `recorded`                                   |
 *
 * @param {object} item SplitFeedItemResponse.
 * @param {{ groupId?: string | null, individualBalanceId?: string | null }} target
 * @param {string} currentUserId
 * @returns {{ status: string, amount: number | null }}
 */
export function describeFeedItemForViewer(item, target, currentUserId) {
  if (item?.itemType === 'settlement' && item.settlement) {
    const { settlement } = item;
    if (settlement.deletedAt) {
      return { status: 'revoked', amount: null };
    }
    if (!settlement.payer) {
      return { status: 'recorded', amount: settlement.amount };
    }
    if (currentUserId && settlement.payer.userId === currentUserId) {
      return { status: 'paid', amount: settlement.amount };
    }
    if (currentUserId && settlement.payee?.userId === currentUserId) {
      return { status: 'received', amount: settlement.amount };
    }
    return { status: 'not_involved', amount: null };
  }

  const splitExpense = item?.splitExpense;
  if (!splitExpense) {
    return { status: 'not_involved', amount: null };
  }
  if (splitExpense.deletedAt) {
    return { status: 'deleted', amount: null };
  }

  if (target?.individualBalanceId) {
    const effect = roundToPaise(
      findPairEffect(splitExpense, target.individualBalanceId, currentUserId),
    );
    if (effect > 0) {
      return { status: 'owed', amount: effect };
    }
    if (effect < 0) {
      return { status: 'owe', amount: Math.abs(effect) };
    }
    return { status: 'no_balance', amount: null };
  }

  if (!isViewerInvolved(splitExpense, currentUserId)) {
    return { status: 'not_involved', amount: null };
  }
  const net = roundToPaise(
    findCallerPaid(splitExpense, currentUserId) - findCallerShare(splitExpense, currentUserId),
  );
  if (net > 0) {
    return { status: 'lent', amount: net };
  }
  if (net < 0) {
    return { status: 'borrowed', amount: Math.abs(net) };
  }
  return { status: 'no_balance', amount: null };
}

/**
 * Everything one feed row says (§9.2's "Feed rows" line): the title (split
 * title, or the settlement sentence), the subtitle (payers, or "Deleted by …"),
 * the muted `Also with …` line on a pair feed, and the right-hand status.
 *
 * @param {object} item
 * @param {{ groupId?: string | null, individualBalanceId?: string | null }} target
 * @param {string} currentUserId
 * @param {{ symbol?: string, initiatorName?: string }} [options] `initiatorName`
 *   names a legacy settlement's initiator, which the item does not carry.
 * @returns {{ title: string, subtitle: string | null, secondarySubtitle: string | null,
 *   statusText: string, statusTone: string, glyph: string, glyphTone: string }}
 */
export function buildFeedRowCopy(item, target, currentUserId, { symbol, initiatorName } = {}) {
  const { status, amount } = describeFeedItemForViewer(item, target, currentUserId);
  const statusText = feedStatusText(status, amount, symbol);
  const statusTone = feedStatusTone(status);

  if (item.itemType === 'settlement' && item.settlement) {
    const { settlement } = item;
    return {
      title: settlement.payer
        ? settlementTitle(settlement.payer, settlement.payee, settlement.amount, currentUserId, symbol)
        : legacySettlementTitle(
            { userId: settlement.initiatedByUserId, name: initiatorName },
            settlement.amount,
            currentUserId,
            symbol,
          ),
      subtitle: settlement.deletedAt ? revokedLine(settlement, currentUserId) : null,
      secondarySubtitle: null,
      statusText,
      statusTone,
      glyph: '⇄',
      glyphTone: 'neutral',
      restoredMarker: restoredMarkerFor(item, currentUserId),
    };
  }

  const splitExpense = item.splitExpense ?? {};
  const isDeleted = Boolean(splitExpense.deletedAt);
  return {
    title: splitExpense.title ?? '',
    // Same shape as a Dashboard row (Project Owner, 2026-11-12): the category
    // path first, then who paid.
    subtitle: isDeleted
      ? tombstoneLine(splitExpense, currentUserId)
      : [
          splitExpense.categoryName
            ? formatCategoryPath(splitExpense.parentCategoryName, splitExpense.categoryName)
            : null,
          payersLine(splitExpense, currentUserId, symbol),
        ]
          .filter(Boolean)
          .join(' • '),
    secondarySubtitle:
      !isDeleted && target?.individualBalanceId
        ? describeOtherCounterparts(splitExpense, target.individualBalanceId, currentUserId)
        : null,
    statusText,
    statusTone,
    glyph: splitExpense.categoryGlyph ?? 'M',
    glyphTone: isDeleted ? 'neutral' : splitExpense.categoryTone ?? 'neutral',
    restoredMarker: restoredMarkerFor(item, currentUserId),
  };
}

/**
 * ADR 0031 §5: the "—— Transaction restored by {name} ——" divider, only on a
 * LIVE item that was restored (`restoredAt` survives a later delete).
 *
 * @param {object} item
 * @param {string | null} currentUserId
 * @returns {string | null}
 */
function restoredMarkerFor(item, currentUserId) {
  const entity = item.itemType === 'settlement' ? item.settlement : item.splitExpense;
  if (!entity || entity.deletedAt || !entity.restoredAt) {
    return null;
  }
  return restoredMarker(item.itemType, entity, currentUserId);
}

/**
 * ADR 0031 §4-§5: a live settlement can be selected (long press) and revoked,
 * like a live split expense is deleted. Queued (local preview) rows cannot.
 *
 * @param {object} item
 * @returns {boolean}
 */
export function isFeedItemRevocable(item) {
  return (
    item?.itemType === 'settlement' &&
    Boolean(item.settlement) &&
    !item.settlement.deletedAt &&
    !item.settlement.isLocalPreview &&
    !item.localSyncStatus
  );
}

/** Paise tolerance for comparing balances held as JS numbers. */
const BALANCE_EPSILON = 0.005;

/**
 * ADR 0031 §4 — whether restoring a revoked settlement still fits the
 * balance NOW, the same bound Settle Up and the server apply: the payer must
 * still owe at least the amount and the payee still be owed at least the
 * amount. False once a newer settlement already covered the debt, so the same
 * debt can never be paid twice (Project Owner, 2026-11-29).
 *
 * @param {object} settlement A feed item's `settlement`.
 * @param {{ me: string | null, pairBalance?: number | null,
 *   groupMembers?: object[] | null }} balances `pairBalance` is the viewer's
 *   balance on the settlement's pair (positive = the viewer is owed);
 *   `groupMembers` is the group's `members[]` with `balance`.
 * @returns {boolean}
 */
export function canRestoreSettlement(settlement, { me, pairBalance = null, groupMembers = null }) {
  if (!settlement?.deletedAt || !settlement.payer || !settlement.payee) {
    return false;
  }
  const amount = Number(settlement.amount) - BALANCE_EPSILON;
  if (settlement.groupId) {
    const balanceOf = (party) =>
      (groupMembers ?? []).find((member) =>
        party.userId ? member.userId === party.userId : member.invitedContactId === party.contactId,
      )?.balance;
    const payer = balanceOf(settlement.payer);
    const payee = balanceOf(settlement.payee);
    return Number.isFinite(payer) && Number.isFinite(payee) && -payer >= amount && payee >= amount;
  }
  if (!Number.isFinite(pairBalance) || !me) {
    return false;
  }
  if (settlement.payer.userId === me) {
    return -pairBalance >= amount;
  }
  if (settlement.payee.userId === me) {
    return pairBalance >= amount;
  }
  return false;
}

/**
 * ADR 0031 §3-§4: a tombstone (deleted split expense or revoked settlement)
 * can be tapped to restore it. For a settlement the caller also checks
 * {@link canRestoreSettlement}.
 *
 * @param {object} item
 * @returns {boolean}
 */
export function isFeedItemRestorable(item) {
  if (item?.itemType === 'settlement') {
    return Boolean(item.settlement?.deletedAt);
  }
  return item?.itemType === 'split_expense' && Boolean(item.splitExpense?.deletedAt);
}

/**
 * Only live split rows open Split Expense Detail; tombstones and settlements
 * are not tappable (§7.3, §11.2).
 *
 * @param {object} item
 * @returns {boolean}
 */
export function isFeedItemTappable(item) {
  return (
    item?.itemType === 'split_expense' &&
    Boolean(item.splitExpense) &&
    !item.splitExpense.deletedAt &&
    !item.splitExpense.isLocalPreview
  );
}

/**
 * How each viewer status moves the viewer's balance on this target (positive =
 * the viewer is owed more). Paying a settlement brings a debt back towards
 * zero, so `paid` raises the balance and `received` lowers it.
 */
const BALANCE_DIRECTION_BY_STATUS = {
  lent: 1,
  owed: 1,
  paid: 1,
  borrowed: -1,
  owe: -1,
  received: -1,
};

/**
 * "All expenses before this date have been settled up" (Project Owner,
 * 2026-11-30): the index of the newest feed item at which the viewer's
 * balance on this target was zero. That item and everything older are
 * settled history, collapsed behind a tap.
 *
 * Walks the feed newest first, starting from today's balance and undoing each
 * item's effect, so it works on a partly loaded (paginated) feed: older pages
 * are only needed while no zero point has been found yet. Amounts are summed
 * in paise so rounding cannot hide a zero.
 *
 * Pair feeds only: a group feed always shows every expense (Project Owner,
 * 2026-11-30), so a group target never collapses anything.
 *
 * A legacy settlement (§7.4) has no payer, so its effect is unknown; the walk
 * stops there rather than guess, and nothing older is collapsed.
 *
 * @param {object[]} items Feed items, newest first.
 * @param {{ groupId?: string | null, individualBalanceId?: string | null }} target
 * @param {string | null} currentUserId
 * @param {number | null} currentBalance The viewer's balance now.
 * @returns {number} The first collapsed index, or -1 when nothing is.
 */
export function findSettledCutoffIndex(items, target, currentUserId, currentBalance) {
  if (
    !target?.individualBalanceId ||
    !Number.isFinite(currentBalance) ||
    !currentUserId ||
    !Array.isArray(items)
  ) {
    return -1;
  }
  let runningPaise = Math.round(currentBalance * 100);
  for (let index = 0; index < items.length; index += 1) {
    if (runningPaise === 0) {
      return index;
    }
    const { status, amount } = describeFeedItemForViewer(items[index], target, currentUserId);
    if (status === 'recorded') {
      return -1;
    }
    const direction = BALANCE_DIRECTION_BY_STATUS[status] ?? 0;
    runningPaise -= direction * Math.round((amount ?? 0) * 100);
  }
  return -1;
}

/**
 * Finds a split expense in a list of feed items.
 *
 * @param {object[]} items
 * @param {string} splitExpenseId
 * @returns {object | null}
 */
export function findSplitExpenseInFeed(items, splitExpenseId) {
  const match = (items ?? []).find(
    (item) => item.itemType === 'split_expense' && item.id === splitExpenseId,
  );
  return match?.splitExpense ?? null;
}
