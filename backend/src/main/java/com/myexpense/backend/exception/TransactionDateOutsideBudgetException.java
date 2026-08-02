package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * ADR 0032 §2 — a transaction in a named budget must be dated inside that
 * budget's dates.
 */
public class TransactionDateOutsideBudgetException extends ApiException {

    public TransactionDateOutsideBudgetException() {
        super(HttpStatus.BAD_REQUEST, "TRANSACTION_DATE_OUTSIDE_BUDGET",
                "The date must fall within the budget's start and end dates.");
    }
}
