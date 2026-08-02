package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Sign-up email OTP (ADR 0033 amendment 1). {@code code} is required by the
 * verify endpoint and ignored by send.
 */
public record SignupEmailCodeRequest(
        @NotBlank
        @Email
        @Size(max = 255)
        String email,

        @Pattern(regexp = "^\\d{6}$", message = "must be exactly 6 digits")
        String code) {
}
