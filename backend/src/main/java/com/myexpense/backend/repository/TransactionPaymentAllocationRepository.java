package com.myexpense.backend.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import com.myexpense.backend.entity.TransactionPaymentAllocation;

/**
 * Persistence only for {@code transaction_payment_allocations} (ADR 0029 §2.3).
 *
 * <p><strong>Insert-only table, read-only repository.</strong> It extends
 * {@link Repository} rather than {@code JpaRepository} so no save, update or
 * delete method exists; new rows are inserted with {@code EntityInserter}.
 *
 * <h2>The revision read rule — binding</h2>
 *
 * <p>Every read filters on the parent's <strong>current</strong> revision. A
 * query without a revision predicate is a defect unless its name says it reads
 * history (ADR 0028 §3.3, ADR 0029 §2.3).
 */
public interface TransactionPaymentAllocationRepository extends Repository<TransactionPaymentAllocation, UUID> {

    /**
     * The current-revision allocations of a batch of transactions in
     * <strong>one</strong> query (no N+1, ADR 0029 §5.3), joined to the parent's
     * {@code payment_allocation_revision}. Served by the plain
     * {@code idx_transaction_payment_allocations_transaction_revision}; the two
     * partial uniques cannot serve it. Unordered — the caller applies the
     * contract's order. Callers never pass an empty collection.
     */
    @Query("""
            select a from TransactionPaymentAllocation a
              join Transaction t on t.id = a.transactionId
             where a.transactionId in :transactionIds
               and a.revision = t.paymentAllocationRevision
            """)
    List<TransactionPaymentAllocation> findCurrentByTransactionIdIn(
            @Param("transactionIds") Collection<UUID> transactionIds);
}
