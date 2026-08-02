package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * Base type for every rejected OTP verify (ADR 0033 §2.4). Verify records the
 * failure ({@code failed_attempts}, {@code invalidated_at}) and <em>then</em>
 * throws, so its transaction is {@code noRollbackFor} this type. Without that,
 * the attempt counter would never advance and the 5-attempt limit would never
 * trigger.
 */
public abstract class OtpVerificationFailedException extends ApiException {

    protected OtpVerificationFailedException(String errorCode, String message) {
        super(HttpStatus.BAD_REQUEST, errorCode, message);
    }
}
