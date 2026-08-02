package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * ADR 0032 §1 — two active named budgets may not share a name, ignoring case.
 */
public class BudgetNameTakenException extends ApiException {

    public BudgetNameTakenException() {
        super(HttpStatus.BAD_REQUEST, "BUDGET_NAME_TAKEN",
                "You already have an active budget with this name. Choose another name.");
    }
}
