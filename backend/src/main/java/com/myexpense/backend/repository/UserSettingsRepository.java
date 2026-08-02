package com.myexpense.backend.repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.myexpense.backend.entity.UserSettings;

import jakarta.persistence.LockModeType;

/**
 * Persistence only. The key is the owning user's id ({@code user_settings}
 * is keyed by {@code user_id}), so {@code findById(userId)} is already the
 * owner-scoped lookup — no separate {@code findByUserId} is needed, and no
 * query here can be reached with an id the caller didn't authenticate as
 * (the id always comes from the JWT principal, never from the request).
 */
public interface UserSettingsRepository extends JpaRepository<UserSettings, UUID> {

    /**
     * {@code PATCH /users/me/settings}' write-locked read (ADR 0027 §5.2), so the
     * LWW compare-then-write cannot interleave with a concurrent PATCH.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<UserSettings> findForUpdateByUserId(UUID userId);

    /**
     * ADR 0030 §2.1's {@code optedIn(U)}, computed as its complement: the subset
     * of {@code userIds} whose stored {@code auto_add_split_shares_enabled} is
     * <strong>false</strong>. {@code optedIn(U) = U − result}.
     *
     * <p><strong>Why the complement</strong> (deviation from ADR 0030 BE-1's
     * {@code findUserIdsWithAutoAddSplitSharesEnabled}): the Project Owner ruled
     * 2026-11-23 that the setting is ON by default, and "no row" means
     * defaults (V2 contract). A user with no row must therefore count as opted
     * in, which a query over existing rows can only express by naming the users
     * who turned it off. One query per split write (no N+1).
     *
     * <p>Plain, non-locking read (ADR 0030 §2.2 "at that moment"). The ids come
     * from the split's stored participant rows, never from a request field, and
     * the result is used only to decide whether to create that user's own row.
     * Never return it to the caller. {@code userIds} must be non-empty.
     */
    @Query("SELECT s.userId FROM UserSettings s "
            + "WHERE s.userId IN :userIds AND s.autoAddSplitSharesEnabled = false")
    List<UUID> findUserIdsWithAutoAddSplitSharesDisabled(@Param("userIds") Collection<UUID> userIds);
}
