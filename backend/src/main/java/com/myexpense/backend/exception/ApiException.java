package com.myexpense.backend.exception;

import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;

import com.myexpense.backend.dto.response.ApiErrorResponse;

/**
 * Base type for every domain-level error that {@link GlobalExceptionHandler}
 * maps directly onto {@code ApiErrorResponse} (security-architecture.md §4).
 * Each subclass fixes its own HTTP status and {@code error} code so the
 * mapping table lives next to the condition it represents, not duplicated
 * in the handler.
 */
public abstract class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String errorCode;

    protected ApiException(HttpStatus status, String errorCode, String message) {
        super(message);
        this.status = status;
        this.errorCode = errorCode;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getErrorCode() {
        return errorCode;
    }

    /**
     * Field-level detail for the response's {@code fieldErrors}, or
     * {@code null} (the key is then omitted). {@code null} for every subclass
     * except the few cross-field {@code 400}s that can name the offending field
     * exactly — ADR 0029 §5.2 asks for {@code fieldErrors} on the payment
     * allocation rules, which Bean Validation cannot express.
     */
    public List<ApiErrorResponse.FieldErrorDetail> getFieldErrors() {
        return null;
    }

    /**
     * Machine-readable extras for the response's {@code details}, or
     * {@code null} (the key is then omitted). Used by the OTP errors of
     * ADR 0033 for {@code attemptsRemaining} and {@code retryAfterSeconds}.
     */
    public Map<String, Object> getDetails() {
        return null;
    }
}
