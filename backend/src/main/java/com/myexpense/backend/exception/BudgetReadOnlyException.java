package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * ADR 0032 ruling 5 — a named (extra) budget, or a transaction in one, while the
 * owner is not premium. Also the answer for creating a named budget without
 * premium.
 */
public class BudgetReadOnlyException extends ApiException {

    public BudgetReadOnlyException() {
        super(HttpStatus.FORBIDDEN, "BUDGET_READ_ONLY",
                "This budget is read-only. Upgrade to Premium to add to or change it.");
    }
}
