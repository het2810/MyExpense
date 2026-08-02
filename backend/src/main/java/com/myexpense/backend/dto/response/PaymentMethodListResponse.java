package com.myexpense.backend.dto.response;

import java.util.List;

/**
 * {@code GET /api/v1/payment-methods} → {@code PaymentMethodListResponse}
 * (ADR 0029 §5.1, api-overview.md §16.1).
 *
 * <ul>
 *   <li>{@code paymentMethods} — live rows only, ordered {@code createdAt},
 *       then {@code id}. Not paginated (a free user has at most one; the list
 *       is user-curated and small). Built-ins are never listed.</li>
 *   <li>{@code customMethodLimit} — {@code 1} for a free user, {@code null}
 *       (present, not omitted) for premium = unlimited.</li>
 *   <li>{@code canCreate} — server-derived and advisory; {@code POST}
 *       re-checks under the user-row lock.</li>
 * </ul>
 */
public record PaymentMethodListResponse(
        List<PaymentMethodResponse> paymentMethods,
        Integer customMethodLimit,
        boolean canCreate,
        // ADR 0029 amendment 2: free, over the free limit, and no live method
        // unlocked yet this free period - POST /{id}/unlock on a locked one succeeds.
        boolean canUnlock) {
}
