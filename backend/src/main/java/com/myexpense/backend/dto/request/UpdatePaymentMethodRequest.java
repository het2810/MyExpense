package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request body for {@code PATCH /api/v1/payment-methods/{id}} — a rename
 * (ADR 0029 §5.1, api-overview.md §16.3). Same rules as
 * {@link CreatePaymentMethodRequest}; the name is the only editable field.
 */
public record UpdatePaymentMethodRequest(

        @NotBlank
        @Size(max = 100)
        String name) {
}
