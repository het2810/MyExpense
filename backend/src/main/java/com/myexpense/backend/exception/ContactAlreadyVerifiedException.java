package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/** 409 — the email/phone on the account is already verified; no code is sent. */
public class ContactAlreadyVerifiedException extends ApiException {

    public ContactAlreadyVerifiedException() {
        super(HttpStatus.CONFLICT, "CONTACT_ALREADY_VERIFIED", "This is already verified.");
    }
}
