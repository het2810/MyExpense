package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 PAYMENT_METHOD_UNLOCK_ALREADY_USED} (ADR 0029 amendment 2) — a
 * free user already unlocked one live custom method this free period, and the
 * choice is final while they stay free (Project Owner ruling 2026-11-23: no
 * switching). Deleting the unlocked method, or upgrading, frees it. Decided
 * under the {@code users} row lock. Not retryable.
 */
public class PaymentMethodUnlockUnavailableException extends ApiException {

    public PaymentMethodUnlockUnavailableException() {
        super(HttpStatus.CONFLICT, "PAYMENT_METHOD_UNLOCK_ALREADY_USED",
                "You've already unlocked a payment method on the free plan.");
    }
}
