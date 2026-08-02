package com.myexpense.backend.exception;

import java.util.Map;

import org.springframework.http.HttpStatus;

/** 429 — a code was sent less than the configured cooldown ago. */
public class OtpResendCooldownException extends ApiException {

    private final long retryAfterSeconds;

    public OtpResendCooldownException(long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, "OTP_RESEND_COOLDOWN", "Please wait before requesting another code.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    @Override
    public Map<String, Object> getDetails() {
        return Map.of("retryAfterSeconds", retryAfterSeconds);
    }
}
