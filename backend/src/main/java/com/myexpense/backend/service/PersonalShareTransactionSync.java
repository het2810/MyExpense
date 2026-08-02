package com.myexpense.backend.service;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.entity.ChangeLog;
import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.repository.TransactionRepository;
import com.myexpense.backend.sync.ChangeLogEntityTypes;
import com.myexpense.backend.sync.ChangeSets;
import com.myexpense.backend.sync.WriteContext;

/**
 * ADR 0028 §5, generalised by ADR 0030 §5.1 — a linked consumption-share
 * transaction (the creator's or a member's) after a split edit or delete.
 *
 * <p><strong>Principle:</strong> the transaction is its owner's private record.
 * It is derived from the split, but the owner may have edited or deleted it
 * since. The server must not overwrite a deliberate change and must never
 * resurrect a deleted row.
 *
 * <p><strong>Owner, not creator (ADR 0030).</strong> The owner is either the
 * split's creator (row linked by {@code personal_transaction_id}) or a member
 * whose row was auto-added (ADR 0030 §2). {@code ownerShare} is the owner's
 * participant amount. On a member row the caller always passes
 * {@code newCategory = null}: category never follows there (ADR 0030 §5.2),
 * and {@link #plan} needs no special case because a member row's
 * {@code category_id} never equals the split's (creator's) category id.
 *
 * <h2>Edit — field-level follow (§5.2)</h2>
 * <table border="1">
 *   <caption>Each field follows only while it still equals the split's old value</caption>
 *   <tr><td>{@code title}</td><td>equals the old split title</td></tr>
 *   <tr><td>{@code txn_date}</td><td>equals the old {@code split_date}</td></tr>
 *   <tr><td>{@code category_id} + snapshot</td><td>equals the old split category</td></tr>
 *   <tr><td>{@code amount}</td><td>equals the owner's old share AND
 *       {@code payment_mode <> 'multiple'} (ADR 0029 §6.5; was {@code 'both'})</td></tr>
 * </table>
 * <p>A new owner share of 0 where the amount would follow soft-deletes the
 * transaction. A follow is a <strong>server propagation</strong>: it bumps
 * {@code updated_at} and never touches {@code version} or
 * {@code last_client_write_at}. {@code scope} and {@code group_id} never change.
 *
 * <h2>Delete (§5.3)</h2>
 * <p>A live transaction is soft-deleted with the split's deletion instant,
 * whether or not the user edited it. An already-deleted one is untouched.
 *
 * <h2>Logging (§5.4, ADR 0030 §7.1)</h2>
 * <p>When the actor owns the transaction, one secondary {@code change_log} row
 * ({@code idempotency_key = NULL}). When anyone else acted, no row — the
 * caller appends the clause to the owner's notification instead.
 */
@Service
public class PersonalShareTransactionSync {

    /** What happened to the transaction. */
    public enum Outcome { UNCHANGED, UPDATED, DELETED }

    /**
     * The split values the follow rule compares against. {@code ownerShare} is
     * {@code share(owner)} — the creator's or the member's participant amount.
     */
    record SplitValues(String title, LocalDate date, UUID categoryId, BigDecimal ownerShare) {

        /** The same split values seen from another owner (ADR 0030 §5.2: one split, one share per owner). */
        SplitValues withOwnerShare(BigDecimal share) {
            return new SplitValues(title, date, categoryId, share);
        }
    }

    /** Which fields follow, decided from values only — pinned by unit tests. */
    record FollowPlan(boolean title, boolean date, boolean category, boolean amount, boolean softDelete) {

        static final FollowPlan NONE = new FollowPlan(false, false, false, false, false);

        boolean changesAnything() {
            return title || date || category || amount || softDelete;
        }
    }

    private final TransactionRepository transactionRepository;
    private final ChangeLogWriter changeLogWriter;
    private final TransactionPaymentReader paymentReader;

    public PersonalShareTransactionSync(TransactionRepository transactionRepository, ChangeLogWriter changeLogWriter,
            TransactionPaymentReader paymentReader) {
        this.transactionRepository = transactionRepository;
        this.changeLogWriter = changeLogWriter;
        this.paymentReader = paymentReader;
    }

    /**
     * §5.2 as a pure function. {@code categoryChanged} is whether the split's
     * category actually changed in this edit.
     */
    static FollowPlan plan(Transaction transaction, SplitValues before, SplitValues after) {
        if (transaction == null || transaction.getDeletedAt() != null) {
            return FollowPlan.NONE;
        }
        // ADR 0029 §6.5: a 'multiple' row's allocations would stop summing, so
        // its amount never follows (was <> 'both'). A 'custom' row may follow:
        // a single method has nothing to re-balance.
        boolean amountFollows = transaction.getAmount() != null
                && transaction.getAmount().compareTo(before.ownerShare()) == 0
                && transaction.getPaymentMode() != PaymentMode.MULTIPLE;
        if (amountFollows && after.ownerShare().signum() == 0) {
            return new FollowPlan(false, false, false, false, true);
        }
        boolean title = Objects.equals(transaction.getTitle(), before.title())
                && !Objects.equals(before.title(), after.title());
        boolean date = Objects.equals(transaction.getTxnDate(), before.date())
                && !Objects.equals(before.date(), after.date());
        boolean category = Objects.equals(transaction.getCategoryId(), before.categoryId())
                && !Objects.equals(before.categoryId(), after.categoryId());
        boolean amount = amountFollows && before.ownerShare().compareTo(after.ownerShare()) != 0;
        return new FollowPlan(title, date, category, amount, false);
    }

    /**
     * §5.2 — applies the plan to the (already {@code FOR UPDATE}-locked)
     * transaction.
     *
     * @param newCategory the split's new category snapshot when it changed, else {@code null};
     *        always {@code null} for a member row (ADR 0030 §5.2)
     * @param actorIsOwner whether to write §5.4's secondary change-log row
     *        (the actor owns this transaction, ADR 0030 §7.1)
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Outcome followEdit(Transaction transaction, SplitValues before, SplitValues after,
            CategorySnapshot newCategory, boolean actorIsOwner, WriteContext context,
            OffsetDateTime effectiveWriteAt, OffsetDateTime now) {
        FollowPlan plan = plan(transaction, before, after);
        if (!plan.changesAnything()) {
            return Outcome.UNCHANGED;
        }
        if (plan.softDelete()) {
            return softDelete(transaction, actorIsOwner, context, effectiveWriteAt, now)
                    ? Outcome.DELETED : Outcome.UNCHANGED;
        }
        // A follow never touches payment fields or payment_allocation_revision
        // (ADR 0029 §6.5), so one read serves both sides of the change set.
        TransactionPaymentView payment = paymentReader.read(transaction.getUserId(), transaction);
        Map<String, Object> beforeFields = TransactionService.loggedFields(transaction, false, payment);
        if (plan.title()) {
            transaction.setTitle(after.title());
        }
        if (plan.date()) {
            transaction.setTxnDate(after.date());
        }
        if (plan.category() && newCategory != null) {
            // ADR 0024 §6.2: a write that changes category_id clears the marker.
            transaction.setReassignedFromCategoryId(null);
            newCategory.applyTo(transaction);
        }
        if (plan.amount()) {
            transaction.setAmount(after.ownerShare());
        }
        // Server propagation: version and last_client_write_at untouched;
        // @UpdateTimestamp bumps updated_at.
        Transaction saved = transactionRepository.saveAndFlush(transaction);
        if (actorIsOwner) {
            changeLogWriter.logApplied(saved.getUserId(), ChangeLogEntityTypes.TRANSACTION, saved.getId(),
                    ChangeLog.OPERATION_UPDATE,
                    ChangeSets.update(beforeFields, TransactionService.loggedFields(saved, false, payment)),
                    context, effectiveWriteAt, false);
        }
        return Outcome.UPDATED;
    }

    /**
     * ADR 0031 §3 — the inverse of {@link #softDelete}, for a split restore:
     * the row comes back, {@code version} bumps (a client holding the
     * pre-delete row gets {@code 409} rather than overwriting) and the LWW clock
     * moves. Logged as a secondary {@code restore} row only when the actor owns
     * it, the same rule as the delete. The caller decides which rows qualify.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void restore(Transaction transaction, boolean actorIsOwner, WriteContext context,
            OffsetDateTime effectiveWriteAt) {
        OffsetDateTime deletedAt = transaction.getDeletedAt();
        transaction.setDeletedAt(null);
        transaction.setVersion(transaction.getVersion() + 1);
        transaction.setLastClientWriteAt(effectiveWriteAt);
        Transaction saved = transactionRepository.saveAndFlush(transaction);
        if (actorIsOwner) {
            changeLogWriter.logApplied(saved.getUserId(), ChangeLogEntityTypes.TRANSACTION, saved.getId(),
                    ChangeLog.OPERATION_RESTORE,
                    ChangeSets.restore(deletedAt, TransactionService.loggedFields(saved, false,
                            paymentReader.read(saved.getUserId(), saved))),
                    context, effectiveWriteAt, false);
        }
    }

    /**
     * §5.3 — soft-deletes the live transaction with exactly {@code instant}
     * (the split's deletion instant on a split delete).
     *
     * @return {@code true} when a live row was deleted
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public boolean softDelete(Transaction transaction, boolean actorIsOwner, WriteContext context,
            OffsetDateTime effectiveWriteAt, OffsetDateTime instant) {
        if (transaction == null || transaction.getDeletedAt() != null) {
            return false;
        }
        Map<String, Object> lastValues = TransactionService.loggedFields(transaction, false,
                paymentReader.read(transaction.getUserId(), transaction));
        if (transactionRepository.softDeleteSplitShare(transaction.getId(), instant) != 1) {
            return false;
        }
        if (actorIsOwner) {
            changeLogWriter.logApplied(transaction.getUserId(), ChangeLogEntityTypes.TRANSACTION,
                    transaction.getId(), ChangeLog.OPERATION_DELETE,
                    ChangeSets.delete(lastValues, instant, Map.of()), context, effectiveWriteAt, false);
        }
        return true;
    }
}
