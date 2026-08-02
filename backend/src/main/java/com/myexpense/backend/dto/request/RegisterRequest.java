package com.myexpense.backend.dto.request;

import com.myexpense.backend.dto.validation.PasswordComplexity;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Request body for {@code POST /api/v1/auth/register} (authentication-api.md §1). */
public record RegisterRequest(

        @NotBlank
        @Email
        @Size(max = 255)
        String email,

        @NotBlank
        @PasswordComplexity
        String password,

        @NotBlank
        @Size(max = 100)
        String firstName,

        @NotBlank
        @Size(max = 100)
        String lastName,

        /*
         * Required from 2026-11-29 (Project Owner ruling): the phone number is
         * how a friend's address-book contact finds this account (contact
         * auto-link, api-overview.md §6.2). E.164, the same rule as
         * PATCH /users/me. Unique — a claimed number is 409 PHONE_ALREADY_EXISTS.
         * Not verified by SMS yet (dev-phase ruling; add before launch).
         */
        @NotBlank
        @Pattern(regexp = "^\\+[1-9]\\d{6,14}$", message = "must be in E.164 format, e.g. +919876543210")
        String phone,

        /*
         * ADR 0033 amendment 1 (ruling 2026-12-01): verification is compulsory
         * at sign-up. Each is the one-time proof returned by
         * POST /auth/signup/{email|phone}/verify for exactly this email/phone.
         */
        @NotBlank
        @Size(max = 100)
        String emailVerificationToken,

        @NotBlank
        @Size(max = 100)
        String phoneVerificationToken) {
}
