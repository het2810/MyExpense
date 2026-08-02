package com.myexpense.backend.dto.response;

import java.util.Map;

/**
 * {@code POST /api/v1/receipts/upload-signature} → {@code 200}
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §1.2).
 *
 * <ul>
 *   <li>{@code uploadUrl} — Cloudinary's image upload endpoint.</li>
 *   <li>{@code publicId} — the one value the client keeps after uploading and
 *       sends back as {@code receiptPublicId}. Deliberately echoed from
 *       {@code params.public_id}.</li>
 *   <li>{@code params} — an untyped string map, on purpose: it is Cloudinary's
 *       contract, not ours. The client POSTs every entry verbatim as a form
 *       field, adds {@code file}, and changes nothing. {@code api_key} is a
 *       public identifier, not a leak.</li>
 * </ul>
 *
 * <p>Contains a signature: never log this response (ADR 0020 §7).
 */
public record ReceiptUploadSignatureResponse(
        String uploadUrl,
        String publicId,
        Map<String, String> params) {
}
