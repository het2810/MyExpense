package com.myexpense.backend.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import com.myexpense.backend.entity.PaymentMethod;

import jakarta.persistence.LockModeType;

/**
 * Persistence only for {@code payment_methods} (ADR 0029 §2.1, §5.7).
 *
 * <p><strong>Every method takes {@code userId}</strong> from the principal —
 * there is no bare find-by-id, so an id guessed from another account can never
 * be read (security-architecture.md §2).
 *
 * <p><strong>Extends {@link Repository}, not {@code JpaRepository}, so no
 * {@code delete*} method exists at all</strong> (ADR 0024 / ADR 0029 BE-1: soft
 * delete only). Only the methods declared here are callable; {@link #saveAndFlush}
 * is routed by Spring Data to its {@code SimpleJpaRepository} implementation.
 * Inserts go through {@code EntityInserter} (persist, never merge).
 *
 * <p>Derived queries and bound-parameter JPQL only — no native SQL, nothing
 * concatenated (security-architecture.md §12).
 */
public interface PaymentMethodRepository extends Repository<PaymentMethod, UUID> {

    /**
     * {@code GET /payment-methods}: the caller's live methods, ordered
     * {@code created_at, id}. The {@code id} tie-break is done by PostgreSQL,
     * whose {@code uuid} order (unsigned bytes) equals the canonical
     * lowercase-string order the contract specifies — never re-sort in Java with
     * {@link UUID#compareTo}, which is signed. Served by
     * {@code uq_payment_methods_user_id_id}.
     */
    @Query("""
            select p from PaymentMethod p
             where p.userId = :userId
               and p.deletedAt is null
             order by p.createdAt asc, p.id asc
            """)
    List<PaymentMethod> findLiveByUserId(@Param("userId") UUID userId);

    /** The free-limit count (ADR 0029 §3.2): live rows, locked ones included (ruling 4). */
    long countByUserIdAndDeletedAtIsNull(UUID userId);

    /**
     * {@code PATCH}/{@code DELETE /payment-methods/{id}}: the caller's live row,
     * write-locked. The lock makes a second concurrent delete re-evaluate
     * {@code deleted_at IS NULL} after the first commits, so it answers
     * {@code 404} instead of deleting twice.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<PaymentMethod> findForUpdateByIdAndUserIdAndDeletedAtIsNull(UUID id, UUID userId);

    /**
     * Name pre-check on create (ADR 0029 §4.1 step 4): is there a live method of
     * the caller with this name, case-folded by SQL {@code lower()} on both
     * sides so it agrees with {@code uq_payment_methods_user_id_lower_name}
     * (never Java {@code toLowerCase()}). The index is the race backstop.
     */
    @Query("""
            select count(p) from PaymentMethod p
             where p.userId = :userId
               and p.deletedAt is null
               and lower(p.name) = lower(:name)
            """)
    long countLiveByUserIdAndLowerName(@Param("userId") UUID userId, @Param("name") String name);

    /** The same pre-check on rename, excluding the row being renamed (so a case-only rename is allowed). */
    @Query("""
            select count(p) from PaymentMethod p
             where p.userId = :userId
               and p.deletedAt is null
               and lower(p.name) = lower(:name)
               and p.id <> :excludedId
            """)
    long countLiveByUserIdAndLowerNameExcludingId(
            @Param("userId") UUID userId, @Param("name") String name, @Param("excludedId") UUID excludedId);

    /**
     * The caller's methods with these ids, <strong>deleted included</strong> —
     * one query for a whole page of transactions (names, ADR 0029 §5.3) or for
     * the newly-selected check (§5.4). Owner-scoped: a foreign id simply does
     * not come back. Callers never pass an empty collection.
     */
    List<PaymentMethod> findAllByUserIdAndIdIn(UUID userId, Collection<UUID> ids);

    /** Flushes a rename or soft delete so a unique violation surfaces in the service. */
    <S extends PaymentMethod> S saveAndFlush(S paymentMethod);
}
