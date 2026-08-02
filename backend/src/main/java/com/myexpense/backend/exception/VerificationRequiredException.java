package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * 403 on creating a transaction or a split expense when the caller's email
 * or phone is not verified (ADR 0033 amendment 1, ruling 2026-12-01: "the
 * person adding a transaction" must be verified).
 */
public class VerificationRequiredException extends ApiException {

    public VerificationRequiredException() {
        super(HttpStatus.FORBIDDEN, "VERIFICATION_REQUIRED",
                "Verify your email and phone number to add transactions.");
    }
}
