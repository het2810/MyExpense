package com.myexpense.backend.exception;

import java.util.Map;

/** 400 — wrong code; the challenge stays open with {@code attemptsRemaining} tries left. */
public class OtpInvalidException extends OtpVerificationFailedException {

    private final int attemptsRemaining;

    public OtpInvalidException(int attemptsRemaining) {
        super("OTP_INVALID", "The code is incorrect.");
        this.attemptsRemaining = attemptsRemaining;
    }

    @Override
    public Map<String, Object> getDetails() {
        return Map.of("attemptsRemaining", attemptsRemaining);
    }
}
