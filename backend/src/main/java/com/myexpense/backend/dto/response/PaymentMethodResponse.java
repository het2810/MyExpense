package com.myexpense.backend.dto.response;

import java.time.OffsetDateTime;
import java.util.UUID;

/**
 * {@code PaymentMethodResponse} (ADR 0029 §5.1, api-overview.md §16.1).
 *
 * <p>{@code locked} is computed per response from the owner's current premium
 * state (§3.1) and never stored. No {@code userId} (every row is the caller's)
 * and no {@code deletedAt} (deleted rows are never returned here).
 */
public record PaymentMethodResponse(
        UUID id,
        String name,
        boolean locked,
        OffsetDateTime createdAt,
        OffsetDateTime updatedAt) {
}
