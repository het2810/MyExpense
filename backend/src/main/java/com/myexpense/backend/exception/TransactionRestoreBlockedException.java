package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 TRANSACTION_RESTORE_BLOCKED} — docs/decisions/0031-restore-from-activity-log.md §2.
 *
 * <p>The deleted transaction is a split's linked row (the creator's
 * {@code addToPersonalExpenses} row or a member's auto-added share) and that
 * split is itself deleted. Bringing the row back alone would leave a personal
 * expense for a split that no longer moves anyone's balance; the split is the
 * thing to restore, and restoring it brings its linked rows back with it.
 */
public class TransactionRestoreBlockedException extends ApiException {

    public TransactionRestoreBlockedException() {
        this("This expense came from a split that was deleted. Restore the split instead.");
    }

    private TransactionRestoreBlockedException(String message) {
        super(HttpStatus.CONFLICT, "TRANSACTION_RESTORE_BLOCKED", message);
    }

    /** ADR 0032 §6: the row's named budget was deleted, so it stays deleted. */
    public static TransactionRestoreBlockedException budgetDeleted() {
        return new TransactionRestoreBlockedException(
                "This expense belonged to a budget that was deleted, so it can't be restored.");
    }
}
