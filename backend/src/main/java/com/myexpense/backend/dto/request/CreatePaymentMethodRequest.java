package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request body for {@code POST /api/v1/payment-methods} (ADR 0029 §5.1,
 * api-overview.md §16.2).
 *
 * <p>Bean Validation rejects a missing/blank name and caps the raw input; the
 * exact rules (trim, 1–30 characters after trim, no control characters,
 * reserved and duplicate names) are applied after trimming by
 * {@code PaymentMethodService}, because they are defined on the trimmed value.
 * The raw cap of 100 is an anti-abuse bound only, wide enough that padding
 * around a valid 30-character name is never what rejects it.
 *
 * <p>No {@code id}, {@code userId} or {@code locked}: all server-owned. The
 * management API is online-only and never takes a client id (§2.1, §6.1).
 */
public record CreatePaymentMethodRequest(

        @NotBlank
        @Size(max = 100)
        String name) {
}
