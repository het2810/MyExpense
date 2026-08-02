import { formatCategoryPath } from './categories';
import { getPaymentLabel } from './paymentMethods';
import { describeLocalSyncStatus } from './syncDisplay';

/**
 * What one transaction row in a date-wise list shows (Dashboard, Transaction
 * History), so both lists read the same.
 *
 * - subtitle: the category path (`Food > Snacks`, ADR 0019 §6.2), plus the
 *   group name for a group row. The date lives in the day header.
 * - badges: SPLIT for a split-originated row (its stored paymentMode is only a
 *   NOT NULL placeholder), otherwise the payment label when Payment Mode is on
 *   ("CASH" / "ACCOUNT" / method name / "MULTIPLE", ADR 0029 §7.5); then the
 *   offline-queue status when the row is still queued (ADR 0027 §8.8).
 * - amount: signed, `+` for income and `-` for expense.
 *
 * @param {object} item A `TransactionResponse` row.
 * @param {{ groups: Array<{ id: string, name: string }>,
 *   paymentModeEnabled: boolean, currencySymbol: string }} context
 * @returns {{ subtitle: string, badges: string[], trailingText: string,
 *   trailingTone: 'positive' | 'negative' }}
 */
export function getTransactionRowDisplay(item, { groups, paymentModeEnabled, currencySymbol }) {
  const groupName =
    item.scope === 'group' ? groups.find((group) => group.id === item.groupId)?.name : null;
  const categoryLabel = formatCategoryPath(item.parentCategoryName, item.categoryName);
  const isIncome = item.type === 'income';

  return {
    subtitle: groupName ? `${categoryLabel} • ${groupName}` : categoryLabel,
    badges: [
      item.splitExpenseId
        ? 'SPLIT'
        : paymentModeEnabled && item.type === 'expense' && item.paymentMode
          ? getPaymentLabel(item).toUpperCase()
          : null,
      describeLocalSyncStatus(item.localSyncStatus)?.toUpperCase() ?? null,
    ].filter(Boolean),
    trailingText: `${isIncome ? '+' : '-'}${currencySymbol}${item.amount.toLocaleString('en-IN')}`,
    trailingTone: isIncome ? 'positive' : 'negative',
  };
}
