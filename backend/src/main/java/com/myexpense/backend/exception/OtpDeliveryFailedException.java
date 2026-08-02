package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * 503 — the email/SMS provider refused or failed the send. The send's
 * transaction rolls back, so no challenge row, cooldown or quota is used.
 */
public class OtpDeliveryFailedException extends ApiException {

    public OtpDeliveryFailedException() {
        super(HttpStatus.SERVICE_UNAVAILABLE, "OTP_DELIVERY_FAILED",
                "The code could not be sent right now. Please try again.");
    }
}
