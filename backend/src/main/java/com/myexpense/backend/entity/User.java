package com.myexpense.backend.entity;

import java.time.OffsetDateTime;
import java.util.UUID;

import org.hibernate.annotations.CreationTimestamp;
import org.hibernate.annotations.UpdateTimestamp;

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
 * Maps to the {@code users} table (docs/architecture/data-model.md §1.1).
 * The primary key is application-assigned ({@link UUID#randomUUID()} at
 * creation time in the service layer) rather than relying on the database's
 * {@code gen_random_uuid()} column default, which is only a fallback for
 * inserts that don't specify an id.
 */
@Entity
@Table(name = "users")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@EqualsAndHashCode(of = "id")
public class User {

    @Id
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "email", nullable = false, unique = true, length = 255)
    private String email;

    @Column(name = "phone", length = 20)
    private String phone;

    @Column(name = "password_hash", nullable = false, length = 255)
    private String passwordHash;

    @Column(name = "first_name", nullable = false, length = 100)
    private String firstName;

    @Column(name = "last_name", nullable = false, length = 100)
    private String lastName;

    @Column(name = "email_verified", nullable = false)
    private boolean emailVerified;

    /**
     * V29 / ADR 0033: {@code true} once the user entered a code sent to
     * {@link #phone}. Reset to {@code false} by {@code UserService} whenever
     * the phone changes.
     */
    @Column(name = "phone_verified", nullable = false)
    private boolean phoneVerified;

    @Column(name = "is_premium", nullable = false)
    private boolean premium;

    /**
     * When premium last ended (ADR 0029 §2.4, §3.1). Written <strong>only</strong>
     * by {@code UserService#updatePremium} on a {@code true → false}
     * transition, under the user-row lock; never cleared. Input to the derived
     * payment-method lock. Never exposed in any response.
     */
    @Column(name = "premium_ended_at")
    private OffsetDateTime premiumEndedAt;

    /**
     * The one custom payment method a free user chose to keep usable while
     * holding more than the free limit (ADR 0029 amendment 2, V22). Written
     * only by {@code PaymentMethodService#unlockPaymentMethod} and cleared by
     * {@code UserService#updatePremium} on a {@code true → false} transition.
     * May name a soft-deleted method, which then unlocks nothing. Never exposed.
     */
    @Column(name = "unlocked_payment_method_id")
    private UUID unlockedPaymentMethodId;

    @Column(name = "default_currency_code", nullable = false, length = 3)
    private String defaultCurrencyCode;

    /**
     * V26: the IANA zone the user's device last reported (e.g.
     * {@code Asia/Kolkata}); {@code null} until the app first reports one.
     * Device metadata, not a preference: written only through
     * {@code PATCH /users/me}'s {@code timeZone}. Read through
     * {@code UserTimeZones} wherever the server must write a wall-clock value
     * the user will read as their own.
     */
    @Column(name = "time_zone", length = 64)
    private String timeZone;

    @Column(name = "failed_login_attempts", nullable = false)
    private int failedLoginAttempts;

    @Column(name = "locked_until")
    private OffsetDateTime lockedUntil;

    @CreationTimestamp
    @Column(name = "created_at", nullable = false, updatable = false)
    private OffsetDateTime createdAt;

    @UpdateTimestamp
    @Column(name = "updated_at", nullable = false)
    private OffsetDateTime updatedAt;
}
