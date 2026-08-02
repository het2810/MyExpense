package com.myexpense.backend.dto.response;

import java.time.OffsetDateTime;

/**
 * One entry of {@code GET /api/v1/contacts/invite-eligibility} (ADR 0033
 * amendment 1, ruling 2026-12-01). The split screen shows its "Invite to
 * MyExpense" option only for {@code eligible}.
 *
 * @param phone          the E.164 number asked about
 * @param status         {@code "eligible"}, {@code "member"} (a verified
 *                       account holds the number) or {@code "recently_invited"}
 *                       (an invite went to it within the 30-day window, from
 *                       anyone)
 * @param nextEligibleAt when {@code recently_invited} ends, else {@code null}
 */
public record InviteEligibilityResponse(String phone, String status, OffsetDateTime nextEligibleAt) {
}
