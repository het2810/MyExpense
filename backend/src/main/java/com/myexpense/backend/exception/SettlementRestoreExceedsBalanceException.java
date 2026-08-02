package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 SETTLEMENT_RESTORE_EXCEEDS_BALANCE} — docs/decisions/0031-restore-from-activity-log.md §4.
 *
 * <p>Restoring the settlement would pay more than the payer owes the payee
 * now — typically because a new settlement already covered the debt after
 * this one was revoked. A restore is held to the same bound as Settle Up
 * (ADR 0023 §4), so the same debt can never be paid twice.
 */
public class SettlementRestoreExceedsBalanceException extends ApiException {

    public SettlementRestoreExceedsBalanceException() {
        super(HttpStatus.CONFLICT, "SETTLEMENT_RESTORE_EXCEEDS_BALANCE",
                "This settlement can't be restored because the balance has already been settled since.");
    }
}
