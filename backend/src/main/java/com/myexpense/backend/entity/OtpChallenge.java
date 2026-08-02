package com.myexpense.backend.entity;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

import jakarta.persistence.Column;
import jakarta.persistence.Convert;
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
 * Maps to {@code otp_challenges} (V29, ADR 0033): one row per one-time code
 * sent. {@code codeHash} is an HMAC of the code, never the code itself.
 *
 * <p>A challenge is <em>open</em> while both {@code verifiedAt} and
 * {@code invalidatedAt} are null; at most one open challenge exists per user
 * and channel ({@code uq_otp_challenges_open}). Rows are never deleted.
 */
@Entity
@Table(name = "otp_challenges")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class OtpChallenge {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    /** {@code null} for a {@link OtpPurpose#SIGNUP} challenge (V30): no account exists yet. */
    @Column(name = "user_id", updatable = false)
    private UUID userId;

    @Convert(converter = OtpPurposeConverter.class)
    @Column(name = "purpose", nullable = false, updatable = false, length = 10)
    private OtpPurpose purpose;

    @Convert(converter = OtpChannelConverter.class)
    @Column(name = "channel", nullable = false, updatable = false, length = 10)
    private OtpChannel channel;

    @Column(name = "destination", nullable = false, updatable = false, length = 255)
    private String destination;

    @Column(name = "code_hash", nullable = false, updatable = false, length = 64)
    private String codeHash;

    @Column(name = "failed_attempts", nullable = false)
    private short failedAttempts;

    @Column(name = "expires_at", nullable = false, updatable = false)
    private OffsetDateTime expiresAt;

    @Column(name = "verified_at")
    private OffsetDateTime verifiedAt;

    @Column(name = "invalidated_at")
    private OffsetDateTime invalidatedAt;

    /** Sign-up only (V30): SHA-256 hex of the one-time proof issued on a correct code. */
    @Column(name = "proof_hash", length = 64)
    private String proofHash;

    @Column(name = "proof_expires_at")
    private OffsetDateTime proofExpiresAt;

    /** Sign-up only (V30): when {@code POST /auth/register} spent the proof. */
    @Column(name = "consumed_at")
    private OffsetDateTime consumedAt;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
