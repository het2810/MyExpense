package com.myexpense.backend.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The <strong>only</strong> code in the backend that reads
 * {@code CLOUDINARY_API_SECRET} (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md
 * §4 binding condition 1). Every Cloudinary signature is computed here, so
 * replacing this with the vendor SDK later is a one-file change.
 *
 * <p>No dependency (ADR 0020 §4): Cloudinary's upload signature is
 * "sort the params, join as {@code k=v&k=v}, append the API secret, SHA-1,
 * hex" — taken from Cloudinary's current "Generating authentication
 * signatures" documentation, not from the ADR. Excluded from the signed
 * string per that documentation: {@code file}, {@code cloud_name},
 * {@code resource_type} and {@code api_key}; none of them is ever passed in.
 * SHA-1 is Cloudinary's default account signature algorithm. If an account is
 * switched to SHA-256 in the console, every upload fails loudly with
 * "Invalid Signature" — it never fails silently.
 *
 * <p>The three values have <strong>no default</strong> in
 * {@code application.properties} (ADR 0020 §7), so an unset variable fails at
 * startup. A variable that is set but blank reaches {@link #isConfigured()}
 * and becomes {@code 503 RECEIPT_UPLOAD_UNAVAILABLE} (ADR 0020 §1.4).
 *
 * <p><strong>Never log</strong> the secret, a computed signature, or a signed
 * URL (ADR 0020 §7). Nothing in this class logs at all.
 */
@Component
public class CloudinarySigner {

    private final String cloudName;
    private final String apiKey;
    private final String apiSecret;

    public CloudinarySigner(
            @Value("${app.receipts.cloudinary.cloud-name}") String cloudName,
            @Value("${app.receipts.cloudinary.api-key}") String apiKey,
            @Value("${app.receipts.cloudinary.api-secret}") String apiSecret) {
        this.cloudName = cloudName == null ? "" : cloudName.trim();
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.apiSecret = apiSecret == null ? "" : apiSecret.trim();
    }

    public boolean isConfigured() {
        return !cloudName.isEmpty() && !apiKey.isEmpty() && !apiSecret.isEmpty();
    }

    /** The image upload endpoint for this account. */
    public String imageUploadUrl() {
        return "https://api.cloudinary.com/v1_1/" + cloudName + "/image/upload";
    }

    /**
     * The form fields the client must POST verbatim to {@link #imageUploadUrl()}:
     * {@code toSign} plus {@code api_key} and {@code signature}. Alphabetical,
     * so the response is stable and readable.
     *
     * @param toSign every upload parameter the signature must cover; values
     *               are sent exactly as given
     */
    public Map<String, String> signUploadParams(Map<String, String> toSign) {
        return signedParams(toSign);
    }

    /**
     * A short-lived URL that streams one private ({@code authenticated}) image
     * (ADR 0020 §5.2), via Cloudinary's signed download endpoint
     * ({@code /image/download}) — the expiring mechanism available on every
     * plan, including Free, where token-based URL authentication is not.
     * Signed exactly like an upload ({@code expires_at} is part of the signed
     * string), so Cloudinary refuses it once {@code expiresAtEpochSeconds}
     * passes. A bearer credential for its lifetime: never log or persist it.
     */
    public String signedDownloadUrl(String publicId, String format, long expiresAtEpochSeconds) {
        Map<String, String> toSign = new TreeMap<>();
        toSign.put("expires_at", Long.toString(expiresAtEpochSeconds));
        toSign.put("format", format);
        toSign.put("public_id", publicId);
        toSign.put("timestamp", Long.toString(java.time.Instant.now().getEpochSecond()));
        toSign.put("type", "authenticated");

        StringBuilder url = new StringBuilder("https://api.cloudinary.com/v1_1/")
                .append(cloudName).append("/image/download?");
        signedParams(toSign).forEach((key, value) -> {
            if (url.charAt(url.length() - 1) != '?') {
                url.append('&');
            }
            url.append(key).append('=')
                    .append(java.net.URLEncoder.encode(value, StandardCharsets.UTF_8));
        });
        return url.toString();
    }

    /** {@code toSign} plus {@code api_key} and {@code signature}, alphabetical. */
    private Map<String, String> signedParams(Map<String, String> toSign) {
        TreeMap<String, String> sorted = new TreeMap<>(toSign);
        StringBuilder canonical = new StringBuilder();
        sorted.forEach((key, value) -> {
            if (canonical.length() > 0) {
                canonical.append('&');
            }
            canonical.append(key).append('=').append(value);
        });
        canonical.append(apiSecret);

        TreeMap<String, String> params = new TreeMap<>(sorted);
        params.put("api_key", apiKey);
        params.put("signature", sha1Hex(canonical.toString()));
        return params;
    }

    private static String sha1Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            return HexFormat.of().formatHex(digest.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            // Every Java SE runtime is required to provide SHA-1.
            throw new IllegalStateException("SHA-1 unavailable", e);
        }
    }
}
