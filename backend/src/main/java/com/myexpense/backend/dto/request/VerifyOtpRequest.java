package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/**
 * {@code POST /api/v1/verification/{channel}/verify} body (api-overview.md
 * §17.2). A malformed code is a 400 VALIDATION_ERROR and does not count as an
 * attempt: it cannot match, so it reveals nothing.
 */
public record VerifyOtpRequest(
        @NotBlank
        @Pattern(regexp = "^\\d{6}$", message = "must be exactly 6 digits")
        String code) {
}
