package com.myexpense.backend.exception;

import java.util.Map;

import org.springframework.http.HttpStatus;

/** 429 — too many codes sent to this account or destination within the send window. */
public class OtpSendLimitReachedException extends ApiException {

    private final long retryAfterSeconds;

    public OtpSendLimitReachedException(long retryAfterSeconds) {
        super(HttpStatus.TOO_MANY_REQUESTS, "OTP_SEND_LIMIT_REACHED",
                "Too many codes requested. Please try again later.");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    @Override
    public Map<String, Object> getDetails() {
        return Map.of("retryAfterSeconds", retryAfterSeconds);
    }
}
