package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * 403 on {@code PATCH /users/me} when an email change carries a wrong
 * {@code currentPassword} (ADR 0033 §2.5). Deliberately not a 401: the
 * session is valid, and the app treats every 401 as a terminal sign-out.
 */
public class CurrentPasswordIncorrectException extends ApiException {

    public CurrentPasswordIncorrectException() {
        super(HttpStatus.FORBIDDEN, "CURRENT_PASSWORD_INCORRECT", "The current password is incorrect.");
    }
}
