package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 PAYMENT_METHOD_NAME_ALREADY_EXISTS} (ADR 0029 §4.1/§5.5).
 *
 * <p>The name equals, case-insensitively, a built-in label ("Cash",
 * "Account") or another <strong>live</strong> custom method of the caller.
 * Both the service pre-check and the race backstop
 * ({@code uq_payment_methods_user_id_lower_name}) map here. Not retryable.
 */
public class PaymentMethodNameAlreadyExistsException extends ApiException {

    public PaymentMethodNameAlreadyExistsException() {
        super(HttpStatus.CONFLICT, "PAYMENT_METHOD_NAME_ALREADY_EXISTS",
                "You already have a payment method with this name.");
    }
}
