package com.myexpense.backend.controller;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.myexpense.backend.dto.response.ReceiptUploadSignatureResponse;
import com.myexpense.backend.security.CurrentUserId;
import com.myexpense.backend.service.ReceiptUploadService;

/**
 * HTTP layer only for receipt uploads
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §1).
 *
 * <p>Its own controller because the endpoint addresses no transaction — which
 * is exactly what lets it be called before the transaction exists (§1.3).
 * Authenticated via {@code SecurityConfig}'s {@code /api/v1/receipts/**}
 * matcher; the caller's identity arrives only through {@link CurrentUserId}.
 *
 * <p><strong>The request body is empty by design</strong> (§1.1): no path,
 * folder, filename, content type or size is accepted, because every value
 * that shapes the upload is generated server-side. Do not add one.
 *
 * <p>Rate limiting: the API-wide default tier ({@code ApiRateLimitFilter})
 * plus two stricter per-user buckets in {@link ReceiptUploadService}.
 *
 * <p>There is deliberately no endpoint that takes a {@code publicId} and
 * returns a URL (§5.3). Do not add one.
 */
@RestController
@RequestMapping("/api/v1/receipts")
public class ReceiptController {

    private final ReceiptUploadService receiptUploadService;

    public ReceiptController(ReceiptUploadService receiptUploadService) {
        this.receiptUploadService = receiptUploadService;
    }

    /** ADR 0020 §1 — {@code 200}, not {@code 201}: nothing is created. */
    @PostMapping("/upload-signature")
    public ResponseEntity<ReceiptUploadSignatureResponse> issueUploadSignature(@CurrentUserId UUID userId) {
        return ResponseEntity.ok(receiptUploadService.issueUploadSignature(userId));
    }
}
