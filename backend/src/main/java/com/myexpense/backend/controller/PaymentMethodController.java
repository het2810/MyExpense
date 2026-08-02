package com.myexpense.backend.controller;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.myexpense.backend.dto.request.CreatePaymentMethodRequest;
import com.myexpense.backend.dto.request.UpdatePaymentMethodRequest;
import com.myexpense.backend.dto.response.PaymentMethodListResponse;
import com.myexpense.backend.dto.response.PaymentMethodResponse;
import com.myexpense.backend.security.CurrentUserId;
import com.myexpense.backend.service.PaymentMethodService;

import jakarta.validation.Valid;

/**
 * HTTP layer only for custom payment methods (ADR 0029 §5.1, api-overview.md
 * §16). All four endpoints require {@code Authorization: Bearer}, which
 * {@code SecurityConfig} enforces; the caller's identity arrives only via
 * {@link CurrentUserId}. {@code {id}} names the method, never the user.
 *
 * <p><strong>Online-only</strong> (ADR 0029 §6.1): no {@code WriteContext}
 * parameter, so §15 write headers are ignored, and nothing is written to the
 * change log.
 *
 * <p>Rate limiting: the default per-user tier of {@code ApiRateLimitFilter}
 * covers {@code /api/v1/payment-methods} (it applies to every {@code /api/v1/}
 * path except {@code /api/v1/auth/}). No stricter tier: a method row has no
 * third-party cost or harassment surface (security-architecture.md §11).
 */
@RestController
@RequestMapping("/api/v1/payment-methods")
public class PaymentMethodController {

    private final PaymentMethodService paymentMethodService;

    public PaymentMethodController(PaymentMethodService paymentMethodService) {
        this.paymentMethodService = paymentMethodService;
    }

    /** §16.1 — live custom methods plus limit info. */
    @GetMapping
    public ResponseEntity<PaymentMethodListResponse> listPaymentMethods(@CurrentUserId UUID userId) {
        return ResponseEntity.ok(paymentMethodService.listPaymentMethods(userId));
    }

    /** §16.2 — create; {@code 201 Created}. */
    @PostMapping
    public ResponseEntity<PaymentMethodResponse> createPaymentMethod(
            @CurrentUserId UUID userId, @Valid @RequestBody CreatePaymentMethodRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(paymentMethodService.createPaymentMethod(userId, request));
    }

    /** §16.3 — rename. */
    @PatchMapping("/{id}")
    public ResponseEntity<PaymentMethodResponse> renamePaymentMethod(
            @CurrentUserId UUID userId,
            @PathVariable("id") UUID id,
            @Valid @RequestBody UpdatePaymentMethodRequest request) {
        return ResponseEntity.ok(paymentMethodService.renamePaymentMethod(userId, id, request));
    }

    /** §16.4 — soft delete; {@code 204 No Content}. */
    /** ADR 0029 amendment 2 - keep one locked method usable on the free plan. */
    @PostMapping("/{id}/unlock")
    public ResponseEntity<PaymentMethodResponse> unlockPaymentMethod(
            @CurrentUserId UUID userId, @PathVariable("id") UUID id) {
        return ResponseEntity.ok(paymentMethodService.unlockPaymentMethod(userId, id));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> deletePaymentMethod(@CurrentUserId UUID userId, @PathVariable("id") UUID id) {
        paymentMethodService.deletePaymentMethod(userId, id);
        return ResponseEntity.noContent().build();
    }
}
