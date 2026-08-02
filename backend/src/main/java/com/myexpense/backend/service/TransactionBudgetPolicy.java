package com.myexpense.backend.service;

import java.time.LocalDate;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.myexpense.backend.entity.BudgetPeriod;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.BudgetPeriodNotFoundException;
import com.myexpense.backend.exception.BudgetReadOnlyException;
import com.myexpense.backend.exception.TransactionDateOutsideBudgetException;
import com.myexpense.backend.exception.TransactionRestoreBlockedException;
import com.myexpense.backend.repository.BudgetPeriodRepository;

/**
 * Which budget a transaction belongs to (docs/decisions/0032-multiple-budgets-
 * per-period.md §2 and §4).
 *
 * <p>{@code transactions.budget_period_id} is {@code null} for the default
 * budget line and the id of a named (extra) budget otherwise. A named budget
 * is read-only while its owner is not premium (ruling 5), and its rows must be
 * dated inside its dates.
 *
 * <p>Split share rows are filed by {@link #splitShareBudgets}; once written,
 * the split engine owns them and these checks do not apply to its edits.
 */
@Component
public class TransactionBudgetPolicy {

    private final BudgetPeriodRepository budgetPeriodRepository;

    public TransactionBudgetPolicy(BudgetPeriodRepository budgetPeriodRepository) {
        this.budgetPeriodRepository = budgetPeriodRepository;
    }

    /**
     * {@code POST /transactions} — the value for {@code budget_period_id}.
     *
     * @return {@code null} for the default budget (absent, or the id of a
     *         default period), else the named budget's id
     */
    public UUID resolveForCreate(User owner, UUID budgetPeriodId, LocalDate txnDate) {
        if (budgetPeriodId == null) {
            return null;
        }
        BudgetPeriod budget = budgetPeriodRepository
                .findByIdAndUserIdAndDeletedAtIsNull(budgetPeriodId, owner.getId())
                .orElseThrow(BudgetPeriodNotFoundException::new);
        if (budget.getName() == null) {
            return null;
        }
        if (!owner.isPremium()) {
            throw new BudgetReadOnlyException();
        }
        requireInside(budget, txnDate);
        return budget.getId();
    }

    /**
     * {@code PATCH}/{@code DELETE}/restore of an existing row: a row in a named
     * budget needs premium, and a changed date must stay inside the budget.
     *
     * @param newTxnDate the requested date, or {@code null} when unchanged
     */
    public void requireWritable(User owner, Transaction transaction, LocalDate newTxnDate) {
        if (transaction.getBudgetPeriodId() == null) {
            return;
        }
        if (!owner.isPremium()) {
            throw new BudgetReadOnlyException();
        }
        if (newTxnDate == null || newTxnDate.equals(transaction.getTxnDate())) {
            return;
        }
        budgetPeriodRepository
                .findByIdAndUserIdAndDeletedAtIsNull(transaction.getBudgetPeriodId(), owner.getId())
                .ifPresent(budget -> requireInside(budget, newTxnDate));
    }

    /**
     * ADR 0032 §6 — a row whose named budget was deleted stays deleted:
     * restoring it would bring back an expense with no budget to show it.
     */
    public void requireRestorable(Transaction transaction) {
        if (transaction.getBudgetPeriodId() != null && budgetPeriodRepository
                .findByIdAndUserIdAndDeletedAtIsNull(transaction.getBudgetPeriodId(), transaction.getUserId())
                .isEmpty()) {
            throw TransactionRestoreBlockedException.budgetDeleted();
        }
    }

    /**
     * ADR 0032 §4 — for each user, the named budget their split share row for
     * a split dated {@code splitDate} is filed under. Users absent from the
     * map (or mapped to {@code null}) get the default budget.
     */
    public Map<UUID, UUID> splitShareBudgets(Collection<UUID> userIds, LocalDate splitDate) {
        Map<UUID, UUID> budgets = new HashMap<>();
        if (userIds.isEmpty()) {
            return budgets;
        }
        for (Object[] row : budgetPeriodRepository.findSplitShareBudgets(userIds, splitDate)) {
            budgets.put((UUID) row[0], (UUID) row[1]);
        }
        return budgets;
    }

    private static void requireInside(BudgetPeriod budget, LocalDate txnDate) {
        if (txnDate.isBefore(budget.getStartDate()) || txnDate.isAfter(budget.getEndDate())) {
            throw new TransactionDateOutsideBudgetException();
        }
    }
}
