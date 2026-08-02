package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/** 400 — a phone code was requested for an account that has no phone number yet. */
public class PhoneNotSetException extends ApiException {

    public PhoneNotSetException() {
        super(HttpStatus.BAD_REQUEST, "PHONE_NOT_SET", "Add a phone number before verifying it.");
    }
}
