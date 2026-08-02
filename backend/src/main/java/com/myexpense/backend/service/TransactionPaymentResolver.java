package com.myexpense.backend.service;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.myexpense.backend.dto.request.PaymentAllocationRequest;
import com.myexpense.backend.dto.request.UpdateTransactionRequest;
import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.TransactionPaymentAllocation;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.PaymentRuleViolationException;
import com.myexpense.backend.repository.EntityInserter;

/**
 * The payment half of {@code POST}/{@code PATCH /transactions} (ADR 0029
 * §2.3, §5.2, §5.4), kept out of {@code TransactionService} so the rules read
 * in one place.
 *
 * <h2>Two phases, like the rest of the write path</h2>
 *
 * <ol>
 *   <li>{@code planFor…} — resolves the <em>effective</em> payment state
 *       (submitted value, else stored), validates it, and applies the
 *       "newly selected" rule. Writes nothing.</li>
 *   <li>{@link #applyFields} before the transaction row is saved, then
 *       {@link #insertAllocations} after it is flushed (the allocation FK
 *       points at the row).</li>
 * </ol>
 *
 * <h2>The newly-selected rule (§5.4)</h2>
 *
 * <pre>
 * S   = custom method ids on the STORED row's current state
 * E   = custom method ids on the EFFECTIVE state after this request
 * New = E \ S   -- each must be the caller's, live and unlocked
 * </pre>
 *
 * <p>Ids in {@code E ∩ S} are not checked: a locked or deleted method already
 * on this expense may stay on it, move into or out of its {@code multiple} set,
 * and have its amount changed. On a create {@code S = ∅}.
 *
 * <h2>The revision write rule (§2.3)</h2>
 *
 * <p>A write that enters {@code multiple}, replaces its set, or leaves it bumps
 * {@code payment_allocation_revision} by one and (unless leaving) inserts the
 * new rows at the new revision. Nothing is ever updated or deleted. A write
 * that touches no payment field never bumps.
 */
@Component
public class TransactionPaymentResolver {

    /** The revision of a brand-new row (matches the column default and V20's backfill). */
    static final int INITIAL_PAYMENT_ALLOCATION_REVISION = 1;

    /** One validated allocation to insert. {@code paymentMethodId} non-null iff {@code CUSTOM}. */
    record AllocationEntry(PaymentMode paymentMode, UUID paymentMethodId, BigDecimal amount) {
    }

    /**
     * The resolved payment state of one write.
     *
     * @param newAllocations the set to insert at the (new) revision, or {@code null}
     *                       when no allocation row is written
     * @param bumpRevision   whether {@code payment_allocation_revision} moves (update only)
     */
    record PaymentPlan(PaymentMode mode, UUID paymentMethodId, List<AllocationEntry> newAllocations,
            boolean bumpRevision) {

        static PaymentPlan unchanged(Transaction stored) {
            return new PaymentPlan(stored.getPaymentMode(), stored.getPaymentMethodId(), null, false);
        }
    }

    private final PaymentMethodService paymentMethodService;
    private final EntityInserter entityInserter;

    public TransactionPaymentResolver(PaymentMethodService paymentMethodService, EntityInserter entityInserter) {
        this.paymentMethodService = paymentMethodService;
        this.entityInserter = entityInserter;
    }

    /** {@code POST /transactions}: every referenced custom method is new. */
    PaymentPlan planForCreate(UUID userId, User owner, PaymentMode mode, BigDecimal amount,
            UUID paymentMethodId, List<PaymentAllocationRequest> paymentAllocations) {
        return resolve(userId, owner, mode, amount, paymentMethodId, paymentAllocations,
                null, TransactionPaymentView.builtIn());
    }

    /**
     * {@code PATCH /transactions/{id}} on the already {@code FOR UPDATE}-locked
     * row.
     *
     * @param storedView      the row's current payment detail (the source of {@code S})
     * @param effectiveAmount the amount after this request
     */
    PaymentPlan planForUpdate(UUID userId, User owner, Transaction stored, TransactionPaymentView storedView,
            UpdateTransactionRequest request, BigDecimal effectiveAmount) {
        if (!request.touchesPayment()) {
            // No payment field: never re-validate methods, never bump. The one
            // rule that still applies is that a 'multiple' row's stored
            // allocations must keep summing to its amount.
            if (stored.getPaymentMode() == PaymentMode.MULTIPLE
                    && effectiveAmount.compareTo(stored.getAmount()) != 0) {
                throw PaymentRuleViolationException.allocationsRequiredWithAmount();
            }
            return PaymentPlan.unchanged(stored);
        }
        PaymentMode effectiveMode = request.getPaymentMode() == null
                ? stored.getPaymentMode()
                // Cannot throw: @Pattern has constrained it to the four values.
                : PaymentMode.fromValue(request.getPaymentMode());
        return resolve(userId, owner, effectiveMode, effectiveAmount, request.getPaymentMethodId(),
                request.getPaymentAllocations(), stored, storedView);
    }

    /** Phase 2a — sets the row's payment columns; bumps the revision when the plan says so. */
    void applyFields(PaymentPlan plan, Transaction transaction) {
        transaction.setPaymentMode(plan.mode());
        // Leaving 'custom' nulls the method (chk_transactions_payment_method_matches_mode).
        transaction.setPaymentMethodId(plan.paymentMethodId());
        if (plan.bumpRevision()) {
            transaction.setPaymentAllocationRevision(transaction.getPaymentAllocationRevision() + 1);
        }
    }

    /**
     * Phase 2b — inserts the plan's allocation rows at the row's (already
     * bumped and flushed) revision. INSERT only, via {@link EntityInserter}.
     * A constraint violation propagates to the caller's translator.
     */
    void insertAllocations(PaymentPlan plan, Transaction saved) {
        if (plan.newAllocations() == null) {
            return;
        }
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        for (AllocationEntry entry : plan.newAllocations()) {
            entityInserter.insert(TransactionPaymentAllocation.builder()
                    .id(UUID.randomUUID())
                    .transactionId(saved.getId())
                    .revision(saved.getPaymentAllocationRevision())
                    .paymentMode(entry.paymentMode())
                    .paymentMethodId(entry.paymentMethodId())
                    .amount(entry.amount())
                    .createdAt(now)
                    .updatedAt(now)
                    .build());
        }
    }

    // -------------------------------------------------------------------

    private PaymentPlan resolve(UUID userId, User owner, PaymentMode effectiveMode, BigDecimal effectiveAmount,
            UUID requestedMethodId, List<PaymentAllocationRequest> requestedAllocations,
            Transaction stored, TransactionPaymentView storedView) {
        // The "forbidden" halves of each iff, judged on the effective mode.
        if (effectiveMode != PaymentMode.CUSTOM && requestedMethodId != null) {
            throw PaymentRuleViolationException.paymentMethodIdNotAllowed();
        }
        if (effectiveMode != PaymentMode.MULTIPLE && requestedAllocations != null) {
            throw PaymentRuleViolationException.allocationsNotAllowed();
        }

        PaymentMode storedMode = stored == null ? null : stored.getPaymentMode();
        UUID methodId = null;
        List<AllocationEntry> newAllocations = null;
        Set<UUID> effectiveIds = new LinkedHashSet<>();

        if (effectiveMode == PaymentMode.CUSTOM) {
            methodId = requestedMethodId != null ? requestedMethodId
                    : storedMode == PaymentMode.CUSTOM ? stored.getPaymentMethodId() : null;
            if (methodId == null) {
                throw PaymentRuleViolationException.paymentMethodIdRequired();
            }
            effectiveIds.add(methodId);
        } else if (effectiveMode == PaymentMode.MULTIPLE) {
            if (requestedAllocations != null) {
                newAllocations = validateAllocations(requestedAllocations, effectiveAmount);
                for (AllocationEntry entry : newAllocations) {
                    if (entry.paymentMethodId() != null) {
                        effectiveIds.add(entry.paymentMethodId());
                    }
                }
            } else if (storedMode == PaymentMode.MULTIPLE) {
                // Keeping the stored set: it must still sum to the amount.
                if (effectiveAmount.compareTo(stored.getAmount()) != 0) {
                    throw PaymentRuleViolationException.allocationsRequiredWithAmount();
                }
                effectiveIds.addAll(referencedMethodIds(stored, storedView));
            } else {
                throw PaymentRuleViolationException.allocationsRequired();
            }
        }

        // New = E \ S. Only these are checked for owner / live / unlocked.
        if (stored != null) {
            effectiveIds.removeAll(referencedMethodIds(stored, storedView));
        }
        paymentMethodService.requireNewlySelectable(userId, owner, effectiveIds);

        boolean bumpRevision = stored != null
                && ((storedMode == PaymentMode.MULTIPLE) != (effectiveMode == PaymentMode.MULTIPLE)
                        || newAllocations != null);
        return new PaymentPlan(effectiveMode, methodId, newAllocations, bumpRevision);
    }

    /**
     * §5.2's array rules beyond Bean Validation (which has already enforced
     * 2–20 non-null items, each with a valid mode and a positive 2-decimal
     * amount): method id iff {@code custom}; no repeated built-in; no repeated
     * method id; {@code sum(amount) == amount} exactly.
     *
     * <p>The sum is {@link BigDecimal} arithmetic compared with
     * {@code compareTo} (scale-insensitive, so {@code 100.0} equals
     * {@code 100.00}), never {@code double}. Every operand is already at most
     * scale 2, so the comparison is paise-exact: {@code 33.33 + 66.67 = 100.00}.
     */
    static List<AllocationEntry> validateAllocations(List<PaymentAllocationRequest> requests, BigDecimal amount) {
        Set<PaymentMode> builtIns = EnumSet.noneOf(PaymentMode.class);
        Set<UUID> methodIds = new HashSet<>();
        List<AllocationEntry> entries = new ArrayList<>(requests.size());
        BigDecimal sum = BigDecimal.ZERO;
        for (int index = 0; index < requests.size(); index++) {
            PaymentAllocationRequest request = requests.get(index);
            PaymentMode mode = PaymentMode.fromValue(request.paymentMode());
            boolean custom = mode == PaymentMode.CUSTOM;
            if (custom != (request.paymentMethodId() != null)) {
                throw PaymentRuleViolationException.allocationMethodMismatch(index, custom);
            }
            boolean added = custom ? methodIds.add(request.paymentMethodId()) : builtIns.add(mode);
            if (!added) {
                throw PaymentRuleViolationException.allocationDuplicateMethod(index);
            }
            entries.add(new AllocationEntry(mode, request.paymentMethodId(), request.amount()));
            sum = sum.add(request.amount());
        }
        if (sum.compareTo(amount) != 0) {
            throw PaymentRuleViolationException.allocationsDoNotSumToAmount();
        }
        return entries;
    }

    /** §5.4's {@code S}: the custom method ids on the stored row's current state. */
    private static Set<UUID> referencedMethodIds(Transaction stored, TransactionPaymentView storedView) {
        Set<UUID> ids = new HashSet<>();
        if (stored.getPaymentMode() == PaymentMode.CUSTOM && stored.getPaymentMethodId() != null) {
            ids.add(stored.getPaymentMethodId());
        } else if (stored.getPaymentMode() == PaymentMode.MULTIPLE) {
            for (TransactionPaymentView.Allocation allocation : storedView.allocations()) {
                if (allocation.paymentMethodId() != null) {
                    ids.add(allocation.paymentMethodId());
                }
            }
        }
        return ids;
    }
}
