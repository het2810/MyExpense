package com.myexpense.backend.service;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import com.myexpense.backend.config.ReceiptUploadProperties;
import com.myexpense.backend.dto.response.ReceiptUploadSignatureResponse;
import com.myexpense.backend.exception.RateLimitExceededException;
import com.myexpense.backend.exception.ReceiptUploadUnavailableException;
import com.myexpense.backend.ratelimit.RateLimiter;

/**
 * Issues one signed Cloudinary upload slot per call
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §1, §6).
 *
 * <p>The signature is bound to the caller and one fresh asset slot, never to a
 * transaction (§1.3): {@code {root}/receipts/{userId}/{uuid}}, built from
 * {@link ReceiptPublicIdPolicy#slotFor(UUID)} so the issued value always passes
 * the claim check on {@code POST}/{@code PATCH /transactions}. Nothing is
 * written to the database; the server keeps no record of the issue (§9.1).
 *
 * <h2>The signed parameters, and what each one enforces at Cloudinary's edge</h2>
 * <ul>
 *   <li>{@code public_id} — the slot. Signed, so the client cannot move it.</li>
 *   <li>{@code type=authenticated} — private delivery (§5.1): no unsigned URL
 *       can ever read the asset.</li>
 *   <li>{@code allowed_formats=jpg,jpeg,png} — §6.1's allow-list; HEIC is
 *       excluded on purpose. Cloudinary detects the real format and rejects
 *       anything else, which replaces server-side magic-byte sniffing.</li>
 *   <li>{@code format=jpg} — the stored asset is always JPEG, so the delivery
 *       URL never needs a stored extension.</li>
 *   <li>{@code transformation=c_limit,h_1600,w_1600} — an incoming
 *       transformation: the stored asset is never larger than §6.1's 1600 px
 *       long edge, even if a client skips its own resize.</li>
 *   <li>{@code overwrite=false} — a replayed signature cannot replace the
 *       asset already in its slot.</li>
 * </ul>
 *
 * <p><strong>The 5 MB ceiling is not a signable upload parameter.</strong> It is
 * enforced by the client before requesting a signature, and the account's own
 * per-file limit (10 MB on the Free plan) is the hard backstop. The incoming
 * transformation above bounds what is <em>stored</em> regardless.
 *
 * <p>The configuration check runs before the rate limits, so a misconfigured
 * server does not spend a user's daily allowance on {@code 503}s.
 */
@Service
public class ReceiptUploadService {

    private static final Logger log = LoggerFactory.getLogger(ReceiptUploadService.class);

    private final CloudinarySigner signer;
    private final ReceiptPublicIdPolicy publicIdPolicy;
    private final RateLimiter rateLimiter;
    private final ReceiptUploadProperties properties;

    public ReceiptUploadService(
            CloudinarySigner signer,
            ReceiptPublicIdPolicy publicIdPolicy,
            RateLimiter rateLimiter,
            ReceiptUploadProperties properties) {
        this.signer = signer;
        this.publicIdPolicy = publicIdPolicy;
        this.rateLimiter = rateLimiter;
        this.properties = properties;
    }

    public ReceiptUploadSignatureResponse issueUploadSignature(UUID userId) {
        if (!signer.isConfigured()) {
            log.warn("Receipt upload signature refused: Cloudinary configuration is incomplete");
            throw new ReceiptUploadUnavailableException();
        }
        consumeOrReject("receipt-sign-burst", userId,
                properties.getBurstCapacity(), properties.getBurstWindowSeconds());
        consumeOrReject("receipt-sign-daily", userId,
                properties.getDailyCapacity(), properties.getDailyWindowSeconds());

        String publicId = publicIdPolicy.slotFor(userId) + UUID.randomUUID();

        Map<String, String> toSign = new LinkedHashMap<>();
        toSign.put("allowed_formats", "jpg,jpeg,png");
        toSign.put("format", "jpg");
        toSign.put("overwrite", "false");
        toSign.put("public_id", publicId);
        toSign.put("timestamp", Long.toString(Instant.now().getEpochSecond()));
        toSign.put("transformation", "c_limit,h_1600,w_1600");
        toSign.put("type", "authenticated");

        // The public_id is safe to log (ADR 0020 §7); the signature is not.
        log.info("Receipt upload slot {} issued to user {}", publicId, userId);
        return new ReceiptUploadSignatureResponse(
                signer.imageUploadUrl(), publicId, signer.signUploadParams(toSign));
    }

    private void consumeOrReject(String scope, UUID userId, int capacity, long windowSeconds) {
        if (!rateLimiter.tryConsume(scope + ":" + userId, capacity, Duration.ofSeconds(windowSeconds))) {
            log.info("Receipt upload signature rejected for user {} by the {} limit", userId, scope);
            throw new RateLimitExceededException();
        }
    }
}
