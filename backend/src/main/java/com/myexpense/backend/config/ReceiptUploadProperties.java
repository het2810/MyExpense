package com.myexpense.backend.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import lombok.Getter;
import lombok.Setter;

/**
 * The two per-user limits on {@code POST /api/v1/receipts/upload-signature}
 * (docs/decisions/0020-receipt-upload-cloudinary-signed-direct.md §6.2,
 * security-architecture.md §11's "File uploads" row).
 *
 * <p><strong>Two genuinely independent checks, and neither is redundant.</strong>
 * The burst bucket stops a client loop in seconds. The daily bucket is cost
 * control: a 10-per-10-minute bucket alone still allows about 1,440 authorized
 * uploads a day, and every one costs Cloudinary storage and bandwidth. Both use
 * the existing in-memory {@code RateLimiter}; no table.
 *
 * <p>Operational tuning knobs, not correctness constants. Defaults are ADR 0020
 * §6.2's recommendations. Credentials are deliberately NOT here: only
 * {@code CloudinarySigner} reads them (ADR 0020 §4 binding condition 1).
 */
@ConfigurationProperties(prefix = "app.receipts.upload")
@Getter
@Setter
public class ReceiptUploadProperties {

    private int burstCapacity = 10;
    private long burstWindowSeconds = 600;

    private int dailyCapacity = 50;
    private long dailyWindowSeconds = 86_400;
}
