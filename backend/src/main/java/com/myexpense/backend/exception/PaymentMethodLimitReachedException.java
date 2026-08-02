package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 403 PAYMENT_METHOD_LIMIT_REACHED} (ADR 0029 §3.2/§5.5) — a free user
 * already holds the free number of live custom methods, locked ones included
 * (ruling 4). Decided under the {@code users} row lock, so two concurrent
 * creates cannot both pass. Not retryable.
 */
public class PaymentMethodLimitReachedException extends ApiException {

    public PaymentMethodLimitReachedException() {
        super(HttpStatus.FORBIDDEN, "PAYMENT_METHOD_LIMIT_REACHED",
                "You've reached the free plan limit for custom payment methods.");
    }
}
