package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 404 PAYMENT_METHOD_NOT_FOUND} (ADR 0029 §5.5, api-overview.md §16.5).
 *
 * <p>One identical answer for a method that does not exist, belongs to another
 * user, or is soft-deleted — never a {@code 403}, which would confirm to a
 * non-owner that the id is real (security-architecture.md §2). Raised by
 * {@code PATCH}/{@code DELETE /payment-methods/{id}} and by
 * {@code POST}/{@code PATCH /transactions} for a <em>newly selected</em>
 * method (ADR 0029 §5.4). Not retryable.
 */
public class PaymentMethodNotFoundException extends ApiException {

    public PaymentMethodNotFoundException() {
        super(HttpStatus.NOT_FOUND, "PAYMENT_METHOD_NOT_FOUND", "Payment method not found.");
    }
}
