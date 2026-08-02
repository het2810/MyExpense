package com.myexpense.backend.service;

import java.math.BigDecimal;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.UUID;

import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.SplitExpense;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.TransactionScope;
import com.myexpense.backend.entity.TransactionType;

/**
 * <strong>The one construction path for a split's linked consumption-share
 * transaction</strong> — the creator's row (§9.1 step 3,
 * {@code addToPersonalExpenses}) and every auto-added member row (ADR 0030 §3.1)
 * are built here, parameterised by owner, share, id, category snapshot and
 * {@code last_client_write_at}. Extracted from
 * {@code SplitExpenseService#createConsumptionShareTransaction} (ADR 0030 BE-3,
 * constitution §17: one construction path, not two).
 *
 * <p>Builds only; the caller inserts (INSERT only, ADR 0027 §3.3) and links.
 */
final class SplitShareTransactions {

    /**
     * {@code transactions.version} starts at {@code 1} (api-overview.md §4.1, and
     * the column's own default). Declared here rather than reached for across
     * services — one duplicated literal is acceptable (constitution §25's
     * "duplicate once"), and the alternative is a dependency on
     * {@code TransactionService} for a constant.
     */
    static final int INITIAL_TRANSACTION_VERSION = 1;

    /**
     * The payment mode a split-originated transaction carries.
     *
     * <p><strong>Not an invented default</strong>: it is the fallback the shipped
     * frontend already uses on this exact write ({@code SplitAddExpenseScreen}
     * sends {@code paymentMode: 'cash'} with the comment "same [ASSUMPTION]
     * fallback {@code AddExpenseScreen} already uses when Payment Mode tracking is
     * off/not applicable — not a new invented default (ADR 0005 §6.2)"). §9.1
     * carries no payment-mode field and {@code transactions.payment_mode} is
     * {@code NOT NULL} with no "unspecified" value, so some value must be chosen;
     * choosing the one the client already sends keeps the two paths producing
     * identical rows. Flagged in backend/README.md §16.6. ADR 0030 §3.1: member
     * rows carry the same value.
     */
    static final PaymentMode SPLIT_TRANSACTION_PAYMENT_MODE = PaymentMode.CASH;

    private SplitShareTransactions() {
    }

    /**
     * A new, not-yet-persisted share row of {@code split} owned by
     * {@code ownerId}.
     *
     * @param id                 the row id; also its {@code client_id} (ADR 0027 §3.5)
     * @param share              the owner's participant share — <strong>never</strong>
     *                           the split amount, a payer amount or a net
     *                           (V11 contract item 3, ADR 0025 §7)
     * @param snapshot           the category, already resolved in the OWNER's taxonomy
     * @param lastClientWriteAt  the creator row: the write's effective time; a
     *                           member row: {@code null} (server-only write, ADR 0030 §3.1)
     * @param ownerZone          the OWNER's time zone ({@link UserTimeZones}); the
     *                           row's {@code txn_time} is the moment of save on
     *                           that user's clock, never the server's
     */
    static Transaction newShareTransaction(SplitExpense split, UUID id, UUID ownerId, BigDecimal share,
            CategorySnapshot snapshot, OffsetDateTime lastClientWriteAt, ZoneId ownerZone, UUID budgetPeriodId) {
        boolean groupMode = split.getGroupId() != null;
        Transaction transaction = Transaction.builder()
                .id(id)
                .userId(ownerId)
                // Already trimmed when the split was written.
                .title(split.getTitle())
                .txnDate(split.getSplitDate())
                // §9.1 carries no time field and transactions.txn_time is NOT
                // NULL, so the moment of save is the value — which is also what
                // the shipped frontend sends for this same row
                // ("this screen gains no TIME UI of its own"). Flagged in
                // backend/README.md §16.6.
                //
                // txn_time is a zone-less wall-clock, read back verbatim by its
                // owner — so it is that moment on the OWNER's clock (V26,
                // Project Owner ruling 2026-11-30): A in India and B in London
                // each see the save time in their own zone. UTC when the owner
                // has not reported a zone yet. txn_date stays the split's own
                // date: a calendar day the creator picked, not a clock reading.
                .txnTime(LocalTime.now(ownerZone))
                // THE CONSUMPTION SHARE. Never the split amount.
                .amount(share)
                .type(TransactionType.EXPENSE)
                // A group split's own row is group-scoped; an INDIVIDUAL split's
                // is scope='personal' with groupId null — the shipped frontend's
                // own precedent, and Transaction's Javadoc warns that "group scope
                // is not a synonym for 'came from a split'".
                .scope(groupMode ? TransactionScope.GROUP : TransactionScope.PERSONAL)
                .groupId(groupMode ? split.getGroupId() : null)
                .paymentMode(SPLIT_TRANSACTION_PAYMENT_MODE)
                // ADR 0029 §6.5: still 'cash', so no payment method and no
                // allocation rows; the revision starts at 1.
                .paymentMethodId(null)
                .paymentAllocationRevision(TransactionPaymentResolver.INITIAL_PAYMENT_ALLOCATION_REVISION)
                .notes(null)
                .receiptPublicId(null)
                .clientId(id)
                .version(INITIAL_TRANSACTION_VERSION)
                .splitExpenseId(split.getId())
                .lastClientWriteAt(lastClientWriteAt)
                // ADR 0032 §4: the owner's split-share budget, or null (default).
                .budgetPeriodId(budgetPeriodId)
                .build();
        snapshot.applyTo(transaction);
        return transaction;
    }
}
