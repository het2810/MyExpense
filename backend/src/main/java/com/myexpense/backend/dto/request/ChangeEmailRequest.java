package com.myexpense.backend.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * {@code POST /api/v1/users/me/email} (ADR 0033 amendment 1). The email is the
 * login identifier and the password-reset channel, so the current password is
 * required. Never logged.
 */
public record ChangeEmailRequest(
        @NotBlank
        @Email
        @Size(max = 255)
        String email,

        @NotBlank
        @Size(max = 128)
        String currentPassword) {
}
