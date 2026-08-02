package com.myexpense.backend.exception;

import java.util.List;

import org.springframework.http.HttpStatus;

import com.myexpense.backend.dto.response.ApiErrorResponse;

/**
 * {@code 400 VALIDATION_ERROR} for the payment rules of ADR 0029 that Bean
 * Validation cannot express on a single field: the mode/field "iff" rules, the
 * allocation-set rules (distinct methods, exact sum) and the payment-method
 * name rules applied after trimming (§4.1, §5.2).
 *
 * <p>Unlike {@link TransactionRuleViolationException}, each of these names one
 * field exactly, so the response carries {@code fieldErrors} (ADR 0029 §5.2:
 * "all {@code 400 VALIDATION_ERROR} with {@code fieldErrors}"). One
 * parameterized class with named factories, for the same reason that class
 * gives.
 */
public class PaymentRuleViolationException extends ApiException {

    private static final String SUMMARY = "One or more fields failed validation.";

    private final String field;
    private final String fieldMessage;

    private PaymentRuleViolationException(String field, String fieldMessage) {
        super(HttpStatus.BAD_REQUEST, "VALIDATION_ERROR", SUMMARY);
        this.field = field;
        this.fieldMessage = fieldMessage;
    }

    @Override
    public List<ApiErrorResponse.FieldErrorDetail> getFieldErrors() {
        return List.of(new ApiErrorResponse.FieldErrorDetail(field, fieldMessage));
    }

    /** {@code paymentMethodId} sent while the effective mode is not {@code custom}. */
    public static PaymentRuleViolationException paymentMethodIdNotAllowed() {
        return new PaymentRuleViolationException("paymentMethodId",
                "is allowed only when paymentMode is 'custom'");
    }

    /** Effective mode {@code custom} with no method, sent or stored. */
    public static PaymentRuleViolationException paymentMethodIdRequired() {
        return new PaymentRuleViolationException("paymentMethodId",
                "is required when paymentMode is 'custom'");
    }

    /** {@code paymentAllocations} sent while the effective mode is not {@code multiple}. */
    public static PaymentRuleViolationException allocationsNotAllowed() {
        return new PaymentRuleViolationException("paymentAllocations",
                "is allowed only when paymentMode is 'multiple'");
    }

    /** Effective mode {@code multiple} with no allocation set, sent or stored. */
    public static PaymentRuleViolationException allocationsRequired() {
        return new PaymentRuleViolationException("paymentAllocations",
                "is required when paymentMode is 'multiple'");
    }

    /**
     * {@code amount} changed on a {@code multiple} row without a new set: the
     * stored allocations would no longer sum (ADR 0029 §5.2).
     */
    public static PaymentRuleViolationException allocationsRequiredWithAmount() {
        return new PaymentRuleViolationException("paymentAllocations",
                "must be sent together with amount when the amount of a 'multiple' payment changes");
    }

    /** An allocation whose {@code paymentMethodId} does not match its own {@code paymentMode}. */
    public static PaymentRuleViolationException allocationMethodMismatch(int index, boolean custom) {
        return new PaymentRuleViolationException("paymentAllocations[" + index + "].paymentMethodId",
                custom ? "is required when paymentMode is 'custom'"
                        : "is allowed only when paymentMode is 'custom'");
    }

    /** Two allocations naming the same built-in or the same custom method. */
    public static PaymentRuleViolationException allocationDuplicateMethod(int index) {
        return new PaymentRuleViolationException("paymentAllocations[" + index + "]",
                "names a payment method that is already in the list");
    }

    /** {@code sum(allocation.amount) != amount}, compared exactly at scale 2. */
    public static PaymentRuleViolationException allocationsDoNotSumToAmount() {
        return new PaymentRuleViolationException("paymentAllocations",
                "amounts must add up to amount exactly");
    }

    /** A payment-method name that is empty, too long or contains control characters once trimmed. */
    public static PaymentRuleViolationException invalidName(String message) {
        return new PaymentRuleViolationException("name", message);
    }
}
