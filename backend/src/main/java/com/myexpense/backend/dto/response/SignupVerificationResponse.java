package com.myexpense.backend.dto.response;

/**
 * {@code POST /api/v1/auth/signup/{channel}/verify} → 200 (api-overview.md /
 * authentication-api.md, ADR 0033 amendment 1). {@code verificationToken} is a
 * one-time proof that this email/phone was verified; {@code POST
 * /auth/register} must present it within {@code expiresInSeconds}.
 */
public record SignupVerificationResponse(String verificationToken, long expiresInSeconds) {
}
