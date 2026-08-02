package com.myexpense.backend.entity;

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
 * Maps to the {@code payment_methods} table (ADR 0029 §2.1, data-model.md
 * §2.3, {@code V20__custom_payment_methods.sql}) — a user's
 * <strong>custom</strong> payment methods. The built-ins Cash and Account are
 * not rows (ADR 0029 §1).
 *
 * <p>Owner-scoped: every repository method takes the principal's id, and a
 * missing, foreign or deleted id is one {@code 404 PAYMENT_METHOD_NOT_FOUND}.
 *
 * <p><strong>No {@code is_locked} column, by Project Owner ruling.</strong>
 * Lock is derived at read time from the owner's premium state
 * ({@code PaymentMethodService#isLocked}). No {@code version}, no
 * {@code last_client_write_at}: management is online-only (§6.1).
 *
 * <p><strong>Soft delete only</strong> (ADR 0024): {@link #deletedAt} is set and
 * the row stays, so past transactions keep resolving its name.
 *
 * <p><strong>Timestamps are assigned by the service, never by Hibernate or
 * {@code now()}.</strong> {@link #createdAt} is an input to the lock formula and
 * must come from the clock read taken <em>after</em> the {@code users} row lock
 * (§3.1's clock rule), so there is deliberately no {@code @CreationTimestamp} /
 * {@code @UpdateTimestamp} here.
 *
 * <p>The id is application-assigned ({@link UUID#randomUUID()}) and the row is
 * inserted with {@code EntityInserter} (persist, never merge). Never compare or
 * order ids with {@link UUID#compareTo} — it is signed, PostgreSQL's
 * {@code uuid} order is not.
 */
@Entity
@Table(name = "payment_methods")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class PaymentMethod {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    /** Owner, from the JWT principal only. */
    @Column(name = "user_id", nullable = false, updatable = false)
    private UUID userId;

    /** Stored trimmed, 1–30 characters (ADR 0029 §4.1). */
    @Column(name = "name", nullable = false, length = 30)
    private String name;

    /** Soft delete. A deleted method is never "locked" — it is gone. */
    @Column(name = "deleted_at")
    private OffsetDateTime deletedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
