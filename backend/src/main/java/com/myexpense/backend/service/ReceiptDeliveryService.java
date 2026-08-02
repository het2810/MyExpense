package com.myexpense.backend.service;

import java.time.Instant;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Mints {@code receiptSignedUrl} for {@code GET /transactions/{id}}
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §5.2).
 *
 * <p>Called only after the owner-scoped fetch has succeeded — that ordering is
 * the access control (§5.3). There is deliberately no endpoint that takes a
 * {@code publicId} and returns a URL.
 *
 * <p>Every receipt is stored as JPEG ({@code format=jpg} is a signed upload
 * param in {@link ReceiptUploadService}), so the delivery format is fixed.
 *
 * <p>Returns {@code null} when there is no receipt, or when Cloudinary is not
 * configured: a missing URL must never fail the transaction read (§9.5). The
 * client then shows "receipt attached" without an image (§10.5).
 */
@Service
public class ReceiptDeliveryService {

    private static final String DELIVERY_FORMAT = "jpg";

    private final CloudinarySigner signer;
    private final long ttlSeconds;

    public ReceiptDeliveryService(
            CloudinarySigner signer,
            @Value("${app.receipts.signed-url-ttl-seconds:600}") long ttlSeconds) {
        this.signer = signer;
        this.ttlSeconds = ttlSeconds;
    }

    public String signedUrlFor(String receiptPublicId) {
        if (receiptPublicId == null || !signer.isConfigured()) {
            return null;
        }
        long expiresAt = Instant.now().getEpochSecond() + ttlSeconds;
        return signer.signedDownloadUrl(receiptPublicId, DELIVERY_FORMAT, expiresAt);
    }
}
