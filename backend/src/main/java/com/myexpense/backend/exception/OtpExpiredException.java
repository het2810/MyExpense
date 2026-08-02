package com.myexpense.backend.exception;

/** 400 — the open code passed its expiry; it is now invalidated. Request a new one. */
public class OtpExpiredException extends OtpVerificationFailedException {

    public OtpExpiredException() {
        super("OTP_EXPIRED", "The code has expired. Request a new one.");
    }
}
