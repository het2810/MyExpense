package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * 400 on {@code POST /auth/register} when an email or phone verification
 * token is missing, unknown, for another value, expired or already used
 * (ADR 0033 amendment 1). One code for every case, deliberately.
 */
public class SignupVerificationInvalidException extends ApiException {

    public SignupVerificationInvalidException() {
        super(HttpStatus.BAD_REQUEST, "SIGNUP_VERIFICATION_INVALID",
                "Verify your email and phone number again before creating the account.");
    }
}
