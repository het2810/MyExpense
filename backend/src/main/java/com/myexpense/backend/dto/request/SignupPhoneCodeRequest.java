package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/**
 * Sign-up phone OTP (ADR 0033 amendment 1). {@code code} is required by the
 * verify endpoint and ignored by send.
 */
public record SignupPhoneCodeRequest(
        @NotBlank
        @Pattern(regexp = "^\\+[1-9]\\d{6,14}$", message = "must be in E.164 format, e.g. +919876543210")
        String phone,

        @Pattern(regexp = "^\\d{6}$", message = "must be exactly 6 digits")
        String code) {
}
