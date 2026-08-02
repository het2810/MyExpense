package com.myexpense.backend.exception;

/**
 * 400 — there is no open code to check: none was sent, the last one was
 * already used or invalidated, or the email/phone changed since it was sent.
 */
public class OtpNotRequestedException extends OtpVerificationFailedException {

    public OtpNotRequestedException() {
        super("OTP_NOT_REQUESTED", "There is no active code. Request a new one.");
    }
}
