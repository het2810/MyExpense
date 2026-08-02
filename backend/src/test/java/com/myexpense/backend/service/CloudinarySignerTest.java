package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

class CloudinarySignerTest {

    /**
     * The worked example in Cloudinary's "Generating authentication signatures"
     * documentation: params eager / public_id / timestamp, API secret "abcd".
     */
    @Test
    void uploadSignatureMatchesCloudinaryDocumentedExample() {
        CloudinarySigner signer = new CloudinarySigner("demo", "1234", "abcd");
        Map<String, String> toSign = new LinkedHashMap<>();
        toSign.put("timestamp", "1315060510");
        toSign.put("public_id", "sample_image");
        toSign.put("eager", "w_400,h_300,c_pad|w_260,h_200,c_crop");

        Map<String, String> params = signer.signUploadParams(toSign);

        assertEquals("bfd09f95f331f558cbd1320e67aa8d488770583e", params.get("signature"));
        assertEquals("1234", params.get("api_key"));
        assertEquals("sample_image", params.get("public_id"));
    }

    @Test
    void downloadUrlIsSignedExpiringAndAuthenticated() {
        CloudinarySigner signer = new CloudinarySigner("demo", "1234", "abcd");
        String url = signer.signedDownloadUrl("myexpense/receipts/u/r", "jpg", 1800000000L);

        assertTrue(url.startsWith("https://api.cloudinary.com/v1_1/demo/image/download?"));
        assertTrue(url.contains("expires_at=1800000000"));
        assertTrue(url.contains("public_id=myexpense%2Freceipts%2Fu%2Fr"));
        assertTrue(url.contains("type=authenticated"));
        assertTrue(url.contains("api_key=1234"));
        assertTrue(url.matches(".*signature=[0-9a-f]{40}.*"));
        assertFalse(url.contains("abcd"), "the secret must never appear in the URL");
    }

    @Test
    void blankCredentialIsNotConfigured() {
        assertFalse(new CloudinarySigner("demo", "1234", " ").isConfigured());
        assertTrue(new CloudinarySigner("demo", "1234", "abcd").isConfigured());
    }
}
