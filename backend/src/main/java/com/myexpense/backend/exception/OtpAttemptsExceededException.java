package com.myexpense.backend.exception;

import java.util.Map;

/** 400 — the maximum number of wrong codes was reached; the code is now invalidated. */
public class OtpAttemptsExceededException extends OtpVerificationFailedException {

    public OtpAttemptsExceededException() {
        super("OTP_ATTEMPTS_EXCEEDED", "Too many incorrect codes. Request a new one.");
    }

    @Override
    public Map<String, Object> getDetails() {
        return Map.of("attemptsRemaining", 0);
    }
}
