package com.myexpense.backend.controller;

import java.util.UUID;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.myexpense.backend.dto.request.VerifyOtpRequest;
import com.myexpense.backend.dto.response.OtpChallengeResponse;
import com.myexpense.backend.dto.response.UserProfileResponse;
import com.myexpense.backend.entity.OtpChannel;
import com.myexpense.backend.security.CurrentUserId;
import com.myexpense.backend.service.ContactVerificationService;

import jakarta.validation.Valid;

/**
 * HTTP layer for email/phone OTP verification (api-overview.md §17,
 * ADR 0033). Authenticated like every non-auth endpoint; the account is
 * always the caller's own, resolved from the JWT. The send requests carry no
 * body: a code always goes to the email/phone already on the account, which
 * {@code PATCH /users/me} changes.
 *
 * <p>Not part of the offline write contract: verification is online-only.
 */
@RestController
@RequestMapping("/api/v1/verification")
public class VerificationController {

    private final ContactVerificationService verificationService;

    public VerificationController(ContactVerificationService verificationService) {
        this.verificationService = verificationService;
    }

    @PostMapping("/email/send")
    public ResponseEntity<OtpChallengeResponse> sendEmailCode(@CurrentUserId UUID userId) {
        return ResponseEntity.ok(verificationService.send(userId, OtpChannel.EMAIL));
    }

    @PostMapping("/email/verify")
    public ResponseEntity<UserProfileResponse> verifyEmailCode(
            @CurrentUserId UUID userId, @Valid @RequestBody VerifyOtpRequest request) {
        return ResponseEntity.ok(verificationService.verify(userId, OtpChannel.EMAIL, request.code()));
    }

    @PostMapping("/phone/send")
    public ResponseEntity<OtpChallengeResponse> sendPhoneCode(@CurrentUserId UUID userId) {
        return ResponseEntity.ok(verificationService.send(userId, OtpChannel.PHONE));
    }

    @PostMapping("/phone/verify")
    public ResponseEntity<UserProfileResponse> verifyPhoneCode(
            @CurrentUserId UUID userId, @Valid @RequestBody VerifyOtpRequest request) {
        return ResponseEntity.ok(verificationService.verify(userId, OtpChannel.PHONE, request.code()));
    }
}
