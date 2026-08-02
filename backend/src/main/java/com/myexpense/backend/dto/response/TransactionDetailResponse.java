package com.myexpense.backend.dto.response;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

/**
 * {@code GET /api/v1/transactions/{id}} only (api-overview.md §4.3,
 * docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §5.2): the
 * plain {@link TransactionResponse}, flattened, plus {@code receiptSignedUrl}.
 *
 * <p>A separate type so the list, create and update responses can never carry
 * the URL by accident. {@code receiptSignedUrl} is {@code null} when there is
 * no receipt; otherwise a ~10-minute signed Cloudinary URL, minted per
 * response. Never persisted, never logged, never put in an activity row.
 */
public record TransactionDetailResponse(
        @JsonUnwrapped TransactionResponse transaction,
        String receiptSignedUrl) {
}
