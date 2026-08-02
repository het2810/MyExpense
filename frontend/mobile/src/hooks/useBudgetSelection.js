import { useEffect, useMemo } from 'react';
import { useBudgetStore } from '../store/useBudgetStore';
import { overlayNamedBudgets } from '../offline/overlays/budget';
import { useActiveOps } from './useActiveOps';
import { useBudgetView } from './useBudgetView';
import { useCurrentUserProfile } from './useCurrentUserProfile';
import { useTodayIsoDate } from './useTodayIsoDate';
import { formatHistoryPeriodLabel } from '../utils/transactionHistory';

/**
 * The Dashboard's budget choice (docs/decisions/0032-multiple-budgets-per-period.md §5).
 *
 * - `defaultPeriod` — the default budget line's active period (may be null).
 * - `activeNamedBudgets` — premium named budgets not yet ended, oldest start
 *   first. An ended one has left the dropdown (ruling 4).
 * - `selectedBudget` — the chosen budget, or the default when nothing (or an
 *   ended / unknown budget) is chosen.
 * - `isReadOnly(budget)` — a named budget while the user is not premium
 *   (ruling 5). Never true before the profile has loaded, so nothing flashes
 *   a lock on a premium account.
 * - `labelOf(budget)` — a named budget's name, else the period label.
 *
 * Loads the named budgets once per mount (cache-first via the store).
 */
export function useBudgetSelection() {
  const defaultPeriod = useBudgetView();
  const budgets = useBudgetStore((state) => state.budgets);
  const fetchStartedAt = useBudgetStore((state) => state.fetchStartedAt);
  const selectedBudgetId = useBudgetStore((state) => state.selectedBudgetId);
  const selectBudget = useBudgetStore((state) => state.selectBudget);
  const loadBudgets = useBudgetStore((state) => state.loadBudgets);
  const ops = useActiveOps('budget', fetchStartedAt);
  const profile = useCurrentUserProfile();
  const todayIso = useTodayIsoDate();

  useEffect(() => {
    loadBudgets();
  }, [loadBudgets]);

  const activeNamedBudgets = useMemo(
    () =>
      overlayNamedBudgets(budgets, ops)
        .filter((budget) => budget.endDate >= todayIso)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [budgets, ops, todayIso],
  );

  const selectedNamed = selectedBudgetId
    ? activeNamedBudgets.find((budget) => budget.id === selectedBudgetId) ?? null
    : null;
  const selectedBudget = selectedNamed ?? defaultPeriod;

  const isPremium = profile.isPremium;
  const isProfileLoaded = profile.hasLoaded;

  return useMemo(
    () => ({
      defaultPeriod,
      activeNamedBudgets,
      selectedBudget,
      selectedBudgetId: selectedNamed ? selectedNamed.id : null,
      selectBudget,
      isPremium,
      isReadOnly: (budget) => Boolean(budget?.name) && isProfileLoaded && !isPremium,
      labelOf: (budget) =>
        budget?.name ?? (budget ? formatHistoryPeriodLabel(budget) : ''),
    }),
    [
      defaultPeriod,
      activeNamedBudgets,
      selectedBudget,
      selectedNamed,
      selectBudget,
      isPremium,
      isProfileLoaded,
    ],
  );
}
