package com.myexpense.backend.dto.response;

import java.math.BigDecimal;
import java.util.UUID;

/**
 * One element of {@code TransactionResponse.paymentAllocations} (ADR 0029
 * §5.3). {@code paymentMethodId}/{@code paymentMethodName} are non-null iff
 * {@code paymentMode} is {@code custom}; the name is the method's current one,
 * also when the method is deleted.
 */
public record PaymentAllocationResponse(
        String paymentMode,
        UUID paymentMethodId,
        String paymentMethodName,
        BigDecimal amount) {
}
