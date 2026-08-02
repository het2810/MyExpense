package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 SETTLEMENT_CHANGE_UNAVAILABLE} — docs/decisions/0031-restore-from-activity-log.md §4.
 *
 * <p>The settlement cannot be revoked or restored because the ledger move
 * cannot be reproduced exactly: it was recorded before
 * {@code settlements.initiator_is_payer} existed (V19), so its direction is
 * unknown, or one of its group parties no longer has a balance row.
 */
public class SettlementChangeUnavailableException extends ApiException {

    public SettlementChangeUnavailableException() {
        super(HttpStatus.CONFLICT, "SETTLEMENT_CHANGE_UNAVAILABLE",
                "This settlement can't be changed because it was recorded before this was possible.");
    }
}
