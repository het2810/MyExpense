package com.myexpense.backend.repository;

import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.myexpense.backend.entity.VerificationToken;
import com.myexpense.backend.entity.VerificationTokenType;

public interface VerificationTokenRepository extends JpaRepository<VerificationToken, UUID> {

    Optional<VerificationToken> findByTokenHash(String tokenHash);

    /**
     * Marks every unused token of one type as used. ADR 0033 §2.5: an email
     * change must void outstanding verification links, or an old link would
     * verify the new address.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update VerificationToken t set t.usedAt = :now, t.updatedAt = :now "
            + "where t.userId = :userId and t.tokenType = :type and t.usedAt is null")
    int markUnusedAsUsed(@Param("userId") UUID userId, @Param("type") VerificationTokenType type,
            @Param("now") OffsetDateTime now);
}
