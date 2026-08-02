package com.myexpense.backend.service;

import java.time.DateTimeException;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.stereotype.Component;

import com.myexpense.backend.repository.UserRepository;

/**
 * Each user's own time zone (V26 {@code users.time_zone}), for the few places
 * the server writes a zone-less wall-clock value a user reads as their own —
 * today, a split share transaction's {@code txn_time}.
 *
 * <p>Every instant is still stored in UTC (Project Owner ruling 2026-11-30);
 * this only decides which local clock a {@code TIME} column is read from.
 * A user who has not reported a zone yet, or whose stored zone this JVM no
 * longer recognizes, gets {@link ZoneOffset#UTC} — the pre-V26 behaviour.
 */
@Component
public class UserTimeZones {

    private final UserRepository userRepository;

    public UserTimeZones(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    /** The zone for every id in {@code userIds}; UTC for any without one. */
    public Map<UUID, ZoneId> forUsers(Collection<UUID> userIds) {
        Map<UUID, ZoneId> zones = new HashMap<>();
        if (userIds.isEmpty()) {
            return zones;
        }
        for (Object[] row : userRepository.findReportedTimeZones(userIds)) {
            zones.put((UUID) row[0], parse((String) row[1]));
        }
        for (UUID userId : userIds) {
            zones.putIfAbsent(userId, ZoneOffset.UTC);
        }
        return zones;
    }

    /** The zone for one user; UTC when they have none. */
    public ZoneId forUser(UUID userId) {
        return forUsers(List.of(userId)).get(userId);
    }

    private static ZoneId parse(String zoneId) {
        try {
            return ZoneId.of(zoneId);
        } catch (DateTimeException unknownToThisJvm) {
            // Validated on write, but tzdata can drop or rename an id between
            // JVM releases. A wrong-zone time beats a failed split save.
            return ZoneOffset.UTC;
        }
    }
}
