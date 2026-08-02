package com.myexpense.backend.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Getter;
import lombok.Setter;

/**
 * One-time-code verification settings (ADR 0033 §2.3). Every number is an
 * operational tuning knob; the bounds below are the ones the Project Owner
 * set, and a value outside them fails startup rather than running quietly.
 *
 * <p>{@code hashSecret} keys the HMAC that stores codes. It is bound to
 * {@code OTP_HASH_SECRET}, falling back to {@code JWT_SECRET}, so no new
 * required secret exists (security-architecture.md §6: never committed).
 *
 * <p>{@code emailProvider}/{@code smsProvider} select the
 * {@code OtpDeliveryProvider} bean per channel. Only {@code mock} exists
 * today, and the mock beans do not exist under the {@code prod} profile.
 */
@ConfigurationProperties(prefix = "app.verification.otp")
@Validated
@Getter
@Setter
public class OtpProperties {

    @Min(60)
    @Max(900)
    private int ttlSeconds = 300;

    @Min(1)
    @Max(10)
    private int maxAttempts = 5;

    @Min(30)
    @Max(60)
    private int resendCooldownSeconds = 60;

    /** Codes per user + channel, and per destination, inside one send window. */
    @Min(1)
    private int maxSendsPerWindow = 5;

    @Min(1)
    private int sendWindowMinutes = 60;

    /** Verify requests per user + channel in the token bucket below. */
    @Min(1)
    private int verifyRequestsCapacity = 10;

    @Min(1)
    private int verifyRequestsWindowSeconds = 900;

    /** Lifetime of the proof a correct sign-up code returns (amendment 1). */
    @Min(5)
    @Max(120)
    private int signupProofTtlMinutes = 30;

    /** Sign-up code sends per client IP (unauthenticated, so the IP is the only key). */
    @Min(1)
    private int signupSendsPerIpCapacity = 10;

    @Min(1)
    private int signupSendsPerIpWindowSeconds = 3600;

    /** Email-change password checks per user (POST /users/me/email). */
    @Min(1)
    private int emailChangeCapacity = 5;

    @Min(1)
    private int emailChangeWindowSeconds = 900;

    @NotBlank
    @Size(min = 32, message = "must be at least 32 characters")
    private String hashSecret;

    @NotBlank
    private String emailProvider = "mock";

    @NotBlank
    private String smsProvider = "mock";

    public Duration getTtl() {
        return Duration.ofSeconds(ttlSeconds);
    }

    public Duration getResendCooldown() {
        return Duration.ofSeconds(resendCooldownSeconds);
    }

    public Duration getSendWindow() {
        return Duration.ofMinutes(sendWindowMinutes);
    }
}
