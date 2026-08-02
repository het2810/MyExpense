package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 503 RECEIPT_UPLOAD_UNAVAILABLE}
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §1.4) — the
 * Cloudinary configuration is blank or incomplete. A capability code, not an
 * implementation detail: the client's useful behaviour is "save the expense
 * without a receipt", which a generic {@code 500} cannot express. The message
 * never names which value is missing.
 */
public class ReceiptUploadUnavailableException extends ApiException {

    public ReceiptUploadUnavailableException() {
        super(HttpStatus.SERVICE_UNAVAILABLE, "RECEIPT_UPLOAD_UNAVAILABLE",
                "Receipt upload is temporarily unavailable.");
    }
}
