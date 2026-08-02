package com.myexpense.backend.dto.request;

import java.math.BigDecimal;
import java.util.UUID;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * One element of {@code paymentAllocations} on {@code POST}/{@code PATCH
 * /transactions} (ADR 0029 §5.2).
 *
 * <p>Single-field rules here; the cross-field ones ({@code paymentMethodId}
 * iff {@code custom}, distinct methods across the list, the exact sum) are in
 * {@code TransactionPaymentResolver}. {@code multiple} is never an allocation's
 * own mode.
 */
public record PaymentAllocationRequest(

        @NotBlank
        @Pattern(regexp = "cash|online|custom", message = "must be 'cash', 'online' or 'custom'")
        String paymentMode,

        /* Required iff paymentMode = 'custom'; absent or null otherwise. */
        UUID paymentMethodId,

        /* > 0, at most 2 decimal places and 10 integer digits — numeric(12,2). */
        @NotNull
        @DecimalMin(value = "0", inclusive = false)
        @Digits(integer = 10, fraction = 2)
        BigDecimal amount) {
}
