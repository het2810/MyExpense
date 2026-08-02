package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.myexpense.backend.repository.ActivityRepository;
import com.myexpense.backend.repository.NotificationRepository;

/**
 * ADR 0030 §7.3 — the per-recipient transaction clause is appended to that
 * recipient's NOTIFICATION only, in every fan-out branch, including
 * {@code fanOutMultiContactSplit}; activity rows never carry it, and no other
 * recipient ever sees it. Mocked repositories; no database.
 */
class ActivityFanoutTransactionClauseTest {

    private static final UUID CREATOR = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    private static final UUID MEMBER = UUID.fromString("00000000-0000-0000-0000-0000000000b2");
    private static final UUID OTHER = UUID.fromString("00000000-0000-0000-0000-0000000000c3");
    private static final UUID SPLIT = UUID.fromString("00000000-0000-0000-0000-00000000005e");
    private static final String ADDED = ActivitySentences.memberShareAddedClause(new BigDecimal("225.00"));

    private ActivityFanoutService service;
    /** recipient → every notification message they received. */
    private final Map<UUID, List<String>> notifications = new HashMap<>();
    /** Every activity suffix written. */
    private final List<String> activitySuffixes = new ArrayList<>();

    @BeforeEach
    void setUp() {
        ActivityRepository activities = mock(ActivityRepository.class);
        NotificationRepository notificationRepository = mock(NotificationRepository.class);
        when(activities.insertFanout(anyCollection(), any(), any(), any(), any(), any(), any(), any(), any(),
                any(), any(), any(), any(), any(), any(), any(), any())).thenAnswer(invocation -> {
                    activitySuffixes.add(invocation.getArgument(6));
                    return ((Collection<?>) invocation.getArgument(0)).size();
                });
        when(notificationRepository.insertFanout(anyCollection(), any(), any(), any(), any(), any()))
                .thenAnswer(invocation -> {
                    Collection<UUID> userIds = invocation.getArgument(0);
                    for (UUID userId : userIds) {
                        notifications.computeIfAbsent(userId, key -> new ArrayList<>())
                                .add(invocation.getArgument(2));
                    }
                    return userIds.size();
                });
        service = new ActivityFanoutService(activities, notificationRepository);
    }

    private static Set<UUID> recipients(UUID... ids) {
        return new LinkedHashSet<>(List.of(ids));
    }

    @Test
    void groupSplitSavedAppendsTheClauseToTheOwnersNotificationOnly() {
        service.fanOutSplitSaved(new ActivityFanoutService.SplitSavedFanout(true, CREATOR, "Asha",
                List.of(new ActivityFanoutService.Payer(CREATOR, "Asha")), null, List.of(), "Flat", UUID.randomUUID(),
                null, SPLIT, null, "Dinner", new BigDecimal("900.00"), recipients(CREATOR, MEMBER, OTHER), null,
                Map.of(), Map.of(MEMBER, ADDED)));

        assertTrue(notifications.get(MEMBER).get(0).endsWith(ADDED));
        assertFalse(notifications.get(OTHER).get(0).contains("Your share"));
        assertFalse(notifications.containsKey(CREATOR));
        assertTrue(activitySuffixes.stream().noneMatch(suffix -> suffix.contains("Your share")));
    }

    @Test
    void multiContactSplitSavedAppendsTheClauseToo() {
        service.fanOutSplitSaved(new ActivityFanoutService.SplitSavedFanout(false, CREATOR, "Asha",
                List.of(new ActivityFanoutService.Payer(CREATOR, "Asha")), null,
                List.of(new ActivityFanoutService.Counterpart(MEMBER, "Ben"),
                        new ActivityFanoutService.Counterpart(OTHER, "Cy")),
                null, null, null, SPLIT, null, "Cab", new BigDecimal("900.00"), recipients(CREATOR, MEMBER, OTHER),
                null, Map.of(), Map.of(MEMBER, ADDED)));

        assertTrue(notifications.get(MEMBER).get(0).endsWith(ADDED));
        assertFalse(notifications.get(OTHER).get(0).contains("Your share"));
        assertTrue(activitySuffixes.stream().noneMatch(suffix -> suffix.contains("Your share")));
    }

    @Test
    void splitChangedAppliesEachRecipientsOwnClause() {
        String removed = ActivitySentences.personalTransactionClause(true);
        String updated = ActivitySentences.personalTransactionClause(false);
        service.fanOutSplitChanged(new ActivityFanoutService.SplitChangedFanout(ActivityFanoutService.Change.EDITED, true, OTHER, "Cy",
                "Dinner", "Flat", null, UUID.randomUUID(), SPLIT, null, recipients(OTHER, CREATOR, MEMBER),
                Map.of(), Map.of(CREATOR, updated, MEMBER, removed)));

        assertEquals(1, notifications.get(CREATOR).size());
        assertTrue(notifications.get(CREATOR).get(0).endsWith(updated));
        assertTrue(notifications.get(MEMBER).get(0).endsWith(removed));
        assertFalse(notifications.containsKey(OTHER));
        assertTrue(activitySuffixes.stream().noneMatch(suffix -> suffix.contains("your expenses")));
    }
}
