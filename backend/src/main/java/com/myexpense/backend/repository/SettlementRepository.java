package com.myexpense.backend.repository;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

import jakarta.persistence.LockModeType;

import com.myexpense.backend.entity.Settlement;

/**
 * Persistence only (constitution §9) for {@code settlements}.
 *
 * <p><strong>Insert-only, and that is the complete interface rather than a
 * placeholder.</strong> §10 defines exactly one endpoint,
 * {@code POST /splits/settle}, which INSERTs — and <strong>no endpoint in this
 * phase reads this table at all</strong>: not by group, not by pair, not by user,
 * not by date. {@code V12} checked that against the endpoint list before
 * declining every index on the table, and adding a finder with no caller here
 * would invite one.
 *
 * <p><strong>Superseded 2026-11-29 (ADR 0031 §4, V24):</strong> a settlement can
 * be revoked and restored, so its four V24 marker columns are updated through
 * the entity, after {@link #findForUpdateById}. The row is still never deleted,
 * and every original column stays {@code updatable = false}.
 *
 * <p><strong>Named for later</strong> ({@code V12}): when a settlement-history
 * endpoint is designed it will want {@code findByGroupIdOrderBySettledAtDesc} /
 * {@code findByIndividualBalanceIdOrderBySettledAtDesc}, and the two indexes
 * {@code (group_id, settled_at)} / {@code (individual_balance_id, settled_at)} —
 * in that feature's own migration, measured with {@code EXPLAIN ANALYZE} rather
 * than guessed at.
 *
 * <p>{@code 400 AMOUNT_EXCEEDS_BALANCE} has no constraint behind it and never can
 * — the outstanding balance lives on another table, so it is pure service-layer
 * validation. See {@link IndividualBalanceRepository} and
 * {@link GroupMemberBalanceRepository} for where that bound is actually enforced
 * race-safely.
 */
public interface SettlementRepository extends JpaRepository<Settlement, UUID> {

    /** ADR 0031 §4: revoke/restore re-read the row under a write lock. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Settlement> findForUpdateById(UUID id);
}
