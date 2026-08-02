package com.myexpense.backend.repository;

import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.myexpense.backend.entity.OtpChallenge;
import com.myexpense.backend.entity.OtpChannel;
import com.myexpense.backend.entity.OtpPurpose;

/**
 * Persistence for {@code otp_challenges} (V29, ADR 0033). Every query is
 * scoped by {@code userId} except the per-destination send count, which is
 * deliberately cross-user: it protects the person receiving the code.
 */
public interface OtpChallengeRepository extends JpaRepository<OtpChallenge, UUID> {

    /** The open challenge, if any ({@code uq_otp_challenges_open} allows at most one). */
    @Query("select c from OtpChallenge c where c.userId = :userId and c.channel = :channel "
            + "and c.verifiedAt is null and c.invalidatedAt is null")
    Optional<OtpChallenge> findOpen(@Param("userId") UUID userId, @Param("channel") OtpChannel channel);

    /** The open sign-up challenge for a destination, if any ({@code uq_otp_challenges_signup_open}). */
    @Query("select c from OtpChallenge c where c.purpose = :purpose and c.channel = :channel "
            + "and c.destination = :destination and c.verifiedAt is null and c.invalidatedAt is null")
    Optional<OtpChallenge> findOpenForDestination(@Param("purpose") OtpPurpose purpose,
            @Param("channel") OtpChannel channel, @Param("destination") String destination);

    /** Newest sign-up challenge for a destination, for the sign-up resend cooldown. */
    Optional<OtpChallenge> findFirstByPurposeAndChannelAndDestinationOrderByCreatedAtDesc(
            OtpPurpose purpose, OtpChannel channel, String destination);

    Optional<OtpChallenge> findByProofHash(String proofHash);

    /** Closes the open sign-up challenge for a destination before a new code is sent. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update OtpChallenge c set c.invalidatedAt = :now, c.updatedAt = :now "
            + "where c.purpose = :purpose and c.channel = :channel and c.destination = :destination "
            + "and c.verifiedAt is null and c.invalidatedAt is null")
    int invalidateOpenForDestination(@Param("purpose") OtpPurpose purpose, @Param("channel") OtpChannel channel,
            @Param("destination") String destination, @Param("now") OffsetDateTime now);

    /** Newest challenge for the resend cooldown, whatever its outcome. */
    Optional<OtpChallenge> findFirstByUserIdAndChannelOrderByCreatedAtDesc(UUID userId, OtpChannel channel);

    long countByUserIdAndChannelAndCreatedAtAfter(UUID userId, OtpChannel channel, OffsetDateTime since);

    long countByDestinationAndCreatedAtAfter(String destination, OffsetDateTime since);

    /** Closes the open challenge without a verify, e.g. when the email/phone changes. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update OtpChallenge c set c.invalidatedAt = :now, c.updatedAt = :now "
            + "where c.userId = :userId and c.channel = :channel "
            + "and c.verifiedAt is null and c.invalidatedAt is null")
    int invalidateOpen(@Param("userId") UUID userId, @Param("channel") OtpChannel channel,
            @Param("now") OffsetDateTime now);
}
