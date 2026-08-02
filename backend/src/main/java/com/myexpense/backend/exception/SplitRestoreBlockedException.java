package com.myexpense.backend.exception;

import org.springframework.http.HttpStatus;

/**
 * {@code 409 SPLIT_RESTORE_BLOCKED} — docs/decisions/0031-restore-from-activity-log.md §3.
 *
 * <p>A deleted group split names someone (as payer or participant) who is no
 * longer a member of the group, so its balance effect has nowhere to land.
 */
public class SplitRestoreBlockedException extends ApiException {

    public SplitRestoreBlockedException() {
        super(HttpStatus.CONFLICT, "SPLIT_RESTORE_BLOCKED",
                "This expense can't be restored because someone in it is no longer in the group.");
    }
}
