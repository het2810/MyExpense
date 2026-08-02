package com.myexpense.backend.dto.response;

import java.time.OffsetDateTime;

/**
 * {@code POST /api/v1/verification/{channel}/send} → 200 (api-overview.md
 * §17.1, ADR 0033). Never carries the code: development builds read it from
 * the server log ({@code [DEV OTP STUB]}).
 *
 * @param channel           {@code "email"} or {@code "phone"}
 * @param destination       masked address or number the code went to
 * @param expiresAt         when the code stops working
 * @param resendAvailableAt earliest moment a new code may be requested
 * @param expiresInSeconds          the same expiry, relative to the response.
 *                                  Clients count down from this, so a wrong
 *                                  device clock cannot skew the timer.
 * @param resendAvailableInSeconds  the same cooldown, relative to the response
 * @param codeLength        always 6
 * @param maxAttempts       wrong codes allowed before the code is invalidated
 */
public record OtpChallengeResponse(
        String channel,
        String destination,
        OffsetDateTime expiresAt,
        OffsetDateTime resendAvailableAt,
        long expiresInSeconds,
        long resendAvailableInSeconds,
        int codeLength,
        int maxAttempts) {
}
