package com.myexpense.backend.entity;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * Maps to {@code transaction_payment_allocations} (ADR 0029 §2.3, data-model.md
 * §2.4) — the per-method amounts of a {@code multiple} transaction.
 *
 * <p><strong>Insert-only.</strong> There is no UPDATE and no DELETE path, ever
 * (ADR 0024, ADR 0028 §3.2): every column is {@code updatable = false} and the
 * repository exposes no save or delete method. A row is <strong>current iff
 * {@link #revision} equals {@code transactions.payment_allocation_revision}</strong>;
 * older revisions stay as history.
 *
 * <p>Cross-row rules (≥ 2 current rows, distinct methods, exact sum) are
 * service-enforced in {@code TransactionPaymentResolver}. Same-owner for
 * {@link #paymentMethodId} is also a service rule: this table has no
 * {@code user_id} and its FK is single-column.
 */
@Entity
@Table(name = "transaction_payment_allocations")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class TransactionPaymentAllocation {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "transaction_id", nullable = false, updatable = false)
    private UUID transactionId;

    /** Always set explicitly (the column has no default). */
    @Column(name = "revision", nullable = false, updatable = false)
    private int revision;

    /** {@code cash} | {@code online} | {@code custom} — never {@code multiple}. */
    @Column(name = "payment_mode", nullable = false, updatable = false, length = 10)
    private PaymentMode paymentMode;

    /** Non-null iff {@link #paymentMode} is {@code custom}. */
    @Column(name = "payment_method_id", updatable = false)
    private UUID paymentMethodId;

    /** {@code numeric(12,2)}, {@code > 0}. */
    @Column(name = "amount", nullable = false, updatable = false, precision = 12, scale = 2)
    private BigDecimal amount;

    /** Equal to {@link #updatedAt} forever (insert-only); set by the service. */
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false, updatable = false)
    private OffsetDateTime updatedAt;
}
