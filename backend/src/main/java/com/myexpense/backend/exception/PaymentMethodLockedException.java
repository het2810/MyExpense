package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 403 PAYMENT_METHOD_LOCKED} (ADR 0029 §5.4/§5.5) — a transaction write
 * tried to <em>newly</em> select a custom method that is locked because the
 * caller downgraded from premium (§3.1). A locked method already on the
 * expense is never refused. A {@code 403} leaks nothing here: the caller owns
 * the method (security-architecture.md §4). Not retryable.
 */
public class PaymentMethodLockedException extends ApiException {

    public PaymentMethodLockedException() {
        super(HttpStatus.FORBIDDEN, "PAYMENT_METHOD_LOCKED",
                "This payment method is locked. Choose another one or upgrade to Premium.");
    }
}
