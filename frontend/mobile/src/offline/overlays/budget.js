/**
 * Budget overlay — ADR 0027 §8.8: a queued `budget.save` replaces (or sets)
 * the active period. The last one in queue order wins, as it will on the
 * server. Used by the post-auth gate offline (§8.4 step 2) and by every
 * budget reader.
 *
 * Since ADR 0032 a `budget.save` may instead save a NAMED budget (its preview
 * period has a `name`). Those never touch the default `activePeriod`; they
 * overlay the named list through `overlayNamedBudgets`.
 *
 * Pure.
 *
 * @param {object | null} activePeriod Snapshot.
 * @param {object[]} ops Active ops affecting `budget`, queue order.
 * @returns {object | null}
 */
export function overlayBudget(activePeriod, ops) {
  let period = activePeriod;
  ops.forEach((op) => {
    if (op.type === 'budget.save' && op.preview?.period && !op.preview.period.name) {
      period = { ...op.preview.period, amount: Number(op.preview.period.amount) };
    }
  });
  return period;
}

/**
 * Replaces (or adds) one named budget. Only one budget receives split shares
 * (ADR 0032 §4), so a saved one with the flag clears it on the rest — what
 * the server does in the same request.
 *
 * @param {object[]} budgets
 * @param {object} saved
 * @returns {object[]}
 */
export function upsertNamedBudget(budgets, saved) {
  const others = budgets
    .filter((budget) => budget.id !== saved.id)
    .map((budget) =>
      saved.receivesSplitShares && budget.receivesSplitShares
        ? { ...budget, receivesSplitShares: false }
        : budget,
    );
  return [...others, saved];
}

/**
 * ADR 0032 — queued saves of named budgets, applied over the held list in
 * queue order.
 *
 * @param {object[]} budgets Snapshot of named budgets.
 * @param {object[]} ops Active ops affecting `budget`, queue order.
 * @returns {object[]}
 */
export function overlayNamedBudgets(budgets, ops) {
  let result = budgets;
  ops.forEach((op) => {
    const period = op.type === 'budget.save' ? op.preview?.period : null;
    if (period?.name) {
      result = upsertNamedBudget(result, {
        ...period,
        amount: Number(period.amount),
        receivesSplitShares: period.receivesSplitShares === true,
      });
    }
  });
  return result;
}
