package com.myexpense.backend.entity;

import java.util.Locale;

/**
 * The two contact channels a one-time code can verify (ADR 0033). Mirrors
 * {@code otp_challenges.channel} exactly ({@code 'email'} | {@code 'phone'})
 * and is also the path segment of the verification endpoints
 * ({@code /api/v1/verification/{channel}/...}).
 */
public enum OtpChannel {

    EMAIL("email"),
    PHONE("phone");

    private final String value;

    OtpChannel(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    public static OtpChannel fromValue(String value) {
        String normalized = value == null ? "" : value.toLowerCase(Locale.ROOT);
        for (OtpChannel channel : values()) {
            if (channel.value.equals(normalized)) {
                return channel;
            }
        }
        throw new IllegalArgumentException("Unknown OTP channel: " + value);
    }
}
