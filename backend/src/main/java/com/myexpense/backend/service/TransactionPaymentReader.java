package com.myexpense.backend.service;

import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.myexpense.backend.entity.PaymentMethod;
import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.TransactionPaymentAllocation;
import com.myexpense.backend.repository.PaymentMethodRepository;
import com.myexpense.backend.repository.TransactionPaymentAllocationRepository;

/**
 * Resolves the read-time payment detail of transactions (ADR 0029 §5.3) —
 * custom method names and current-revision allocations — for responses and
 * change-log field maps.
 *
 * <p><strong>No N+1.</strong> For any batch: at most one query for the
 * current-revision allocations of its {@code multiple} rows and one for the
 * names of every referenced method id (deleted included). A batch with no
 * {@code custom}/{@code multiple} row issues no query at all.
 *
 * <p><strong>Names are never snapshotted</strong> (ADR 0029 §4.3): a rename
 * shows on every past transaction, and a deleted method still resolves because
 * it is only soft-deleted.
 *
 * <p>Must run inside a transaction that can see the row's current
 * {@code payment_allocation_revision} in the database — the allocation query
 * joins on it — so a writer flushes before reading.
 */
@Component
public class TransactionPaymentReader {

    /**
     * §5.3's allocation order: {@code cash}, then {@code online}, then
     * {@code custom} by {@code lower(name)}, ties by the method id as a
     * canonical lowercase string. {@link UUID#toString()} is canonical
     * lowercase, so comparing those strings matches PostgreSQL's unsigned
     * {@code uuid} order. <strong>Never {@link UUID#compareTo}</strong> — it
     * compares signed longs and disagrees with PostgreSQL.
     */
    static final Comparator<TransactionPaymentView.Allocation> ALLOCATION_ORDER =
            Comparator.comparingInt((TransactionPaymentView.Allocation a) -> modeRank(a.paymentMode()))
                    .thenComparing(a -> lowerName(a.paymentMethodName()))
                    .thenComparing(a -> a.paymentMethodId() == null ? "" : a.paymentMethodId().toString());

    private final TransactionPaymentAllocationRepository allocationRepository;
    private final PaymentMethodRepository paymentMethodRepository;

    public TransactionPaymentReader(TransactionPaymentAllocationRepository allocationRepository,
            PaymentMethodRepository paymentMethodRepository) {
        this.allocationRepository = allocationRepository;
        this.paymentMethodRepository = paymentMethodRepository;
    }

    /** One row; the same assembler as the batch read. */
    public TransactionPaymentView read(UUID userId, Transaction transaction) {
        return readAll(userId, List.of(transaction)).get(transaction.getId());
    }

    /**
     * A page of the caller's rows → id → view. Every row of the input has an
     * entry. {@code userId} scopes the name lookup; every row passed must
     * belong to that user.
     */
    public Map<UUID, TransactionPaymentView> readAll(UUID userId, Collection<Transaction> transactions) {
        List<UUID> multipleIds = new ArrayList<>();
        Set<UUID> methodIds = new LinkedHashSet<>();
        for (Transaction transaction : transactions) {
            if (transaction.getPaymentMode() == PaymentMode.MULTIPLE) {
                multipleIds.add(transaction.getId());
            } else if (transaction.getPaymentMode() == PaymentMode.CUSTOM && transaction.getPaymentMethodId() != null) {
                methodIds.add(transaction.getPaymentMethodId());
            }
        }

        Map<UUID, List<TransactionPaymentAllocation>> allocationsByTransaction = new HashMap<>();
        if (!multipleIds.isEmpty()) {
            for (TransactionPaymentAllocation allocation : allocationRepository.findCurrentByTransactionIdIn(multipleIds)) {
                allocationsByTransaction.computeIfAbsent(allocation.getTransactionId(), id -> new ArrayList<>())
                        .add(allocation);
                if (allocation.getPaymentMethodId() != null) {
                    methodIds.add(allocation.getPaymentMethodId());
                }
            }
        }

        Map<UUID, String> namesById = new HashMap<>();
        if (!methodIds.isEmpty()) {
            for (PaymentMethod method : paymentMethodRepository.findAllByUserIdAndIdIn(userId, methodIds)) {
                namesById.put(method.getId(), method.getName());
            }
        }

        Map<UUID, TransactionPaymentView> views = new HashMap<>();
        for (Transaction transaction : transactions) {
            views.put(transaction.getId(), toView(transaction, allocationsByTransaction, namesById));
        }
        return views;
    }

    private static TransactionPaymentView toView(Transaction transaction,
            Map<UUID, List<TransactionPaymentAllocation>> allocationsByTransaction, Map<UUID, String> namesById) {
        PaymentMode mode = transaction.getPaymentMode();
        if (mode == PaymentMode.CUSTOM) {
            UUID methodId = transaction.getPaymentMethodId();
            return new TransactionPaymentView(methodId, methodId == null ? null : namesById.get(methodId), List.of());
        }
        if (mode == PaymentMode.MULTIPLE) {
            List<TransactionPaymentView.Allocation> allocations = new ArrayList<>();
            for (TransactionPaymentAllocation row : allocationsByTransaction.getOrDefault(transaction.getId(), List.of())) {
                UUID methodId = row.getPaymentMethodId();
                allocations.add(new TransactionPaymentView.Allocation(row.getPaymentMode(), methodId,
                        methodId == null ? null : namesById.get(methodId), row.getAmount()));
            }
            allocations.sort(ALLOCATION_ORDER);
            return new TransactionPaymentView(null, null, List.copyOf(allocations));
        }
        return TransactionPaymentView.builtIn();
    }

    private static int modeRank(PaymentMode mode) {
        return switch (mode) {
            case CASH -> 0;
            case ONLINE -> 1;
            case CUSTOM -> 2;
            case MULTIPLE -> 3;
        };
    }

    private static String lowerName(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT);
    }
}
