package com.myexpense.backend.entity;

import java.util.Locale;

/**
 * Why a one-time code was sent (V30, ADR 0033 amendment 1). Mirrors
 * {@code otp_challenges.purpose}.
 * <ul>
 *   <li>{@code ACCOUNT} — verify the email/phone of an existing, signed-in
 *       account ({@code user_id} set).</li>
 *   <li>{@code SIGNUP} — verify an email/phone on the Sign Up screen before
 *       the account exists ({@code user_id} null). A correct code yields a
 *       one-time proof that {@code POST /auth/register} must present.</li>
 * </ul>
 */
public enum OtpPurpose {

    ACCOUNT("account"),
    SIGNUP("signup");

    private final String value;

    OtpPurpose(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    public static OtpPurpose fromValue(String value) {
        String normalized = value == null ? "" : value.toLowerCase(Locale.ROOT);
        for (OtpPurpose purpose : values()) {
            if (purpose.value.equals(normalized)) {
                return purpose;
            }
        }
        throw new IllegalArgumentException("Unknown OTP purpose: " + value);
    }
}
