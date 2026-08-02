package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 404 SETTLEMENT_NOT_FOUND} — docs/decisions/0031-restore-from-activity-log.md §4.
 *
 * <p>No such settlement, one the caller is not involved in (not a member of its
 * group, not a party to its pair), or — on revoke — one already revoked, which
 * a client treats as success, like a second split delete.
 */
public class SettlementNotFoundException extends ApiException {

    public SettlementNotFoundException() {
        super(HttpStatus.NOT_FOUND, "SETTLEMENT_NOT_FOUND", "That settlement no longer exists.");
    }
}
