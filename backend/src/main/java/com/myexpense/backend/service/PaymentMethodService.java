package com.myexpense.backend.service;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import org.hibernate.exception.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.dto.request.CreatePaymentMethodRequest;
import com.myexpense.backend.dto.request.UpdatePaymentMethodRequest;
import com.myexpense.backend.dto.response.PaymentMethodListResponse;
import com.myexpense.backend.dto.response.PaymentMethodResponse;
import com.myexpense.backend.entity.PaymentMethod;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.PaymentMethodLimitReachedException;
import com.myexpense.backend.exception.PaymentMethodUnlockUnavailableException;
import com.myexpense.backend.exception.PaymentMethodLockedException;
import com.myexpense.backend.exception.PaymentMethodNameAlreadyExistsException;
import com.myexpense.backend.exception.PaymentMethodNotFoundException;
import com.myexpense.backend.exception.PaymentRuleViolationException;
import com.myexpense.backend.exception.UnauthorizedException;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.PaymentMethodRepository;
import com.myexpense.backend.repository.UserRepository;

/**
 * Business rules for custom payment methods (ADR 0029 §3, §4, §5.1;
 * api-overview.md §16).
 *
 * <p>Owner-scoped throughout: the user id comes from the JWT, every repository
 * call takes it, and a missing, foreign or deleted id is one
 * {@code 404 PAYMENT_METHOD_NOT_FOUND}.
 *
 * <p><strong>Online-only management</strong> (ADR 0029 §6.1): these endpoints
 * take no §15 write headers, write no {@code change_log} row and no activity
 * (the premium toggle is the precedent).
 *
 * <p><strong>The lock is derived here and only here</strong> ({@link #isLocked}),
 * and reused by the transaction write path ({@link #requireNewlySelectable}).
 *
 * <p>Logging: ids and outcomes only — never a method name (constitution §23;
 * ADR 0029 §5.7 treats names like other personal financial detail).
 *
 * <p>No {@code noRollbackFor}: every rejection is decided before a write.
 */
@Service
public class PaymentMethodService {

    private static final Logger log = LoggerFactory.getLogger(PaymentMethodService.class);

    /** ADR 0029 §3.2 / ruling 2: a free user may hold this many live custom methods, locked ones included. */
    static final int FREE_CUSTOM_PAYMENT_METHOD_LIMIT = 1;

    /** ADR 0029 §4.1: 1–30 characters after trimming, counted as code points like PostgreSQL's varchar. */
    static final int MAX_NAME_LENGTH = 30;

    /** The live-name unique index — the race backstop for {@code 409}. Matched by full name. */
    private static final String UQ_LOWER_NAME = "uq_payment_methods_user_id_lower_name";

    private final PaymentMethodRepository paymentMethodRepository;
    private final UserRepository userRepository;
    private final EntityInserter entityInserter;

    public PaymentMethodService(PaymentMethodRepository paymentMethodRepository, UserRepository userRepository,
            EntityInserter entityInserter) {
        this.paymentMethodRepository = paymentMethodRepository;
        this.userRepository = userRepository;
        this.entityInserter = entityInserter;
    }

    // -------------------------------------------------------------------
    // Endpoints
    // -------------------------------------------------------------------

    /** {@code GET /api/v1/payment-methods} (§16.1). */
    @Transactional(readOnly = true)
    public PaymentMethodListResponse listPaymentMethods(UUID userId) {
        User user = requireUser(userId);
        List<PaymentMethod> methods = paymentMethodRepository.findLiveByUserId(userId);
        List<PaymentMethodResponse> responses = new ArrayList<>(methods.size());
        for (PaymentMethod method : methods) {
            responses.add(toResponse(method, isLocked(user, methods.size(), method.getId())));
        }
        boolean canCreate = user.isPremium() || methods.size() < FREE_CUSTOM_PAYMENT_METHOD_LIMIT;
        Integer limit = user.isPremium() ? null : FREE_CUSTOM_PAYMENT_METHOD_LIMIT;
        boolean canUnlock = !user.isPremium()
                && methods.size() > FREE_CUSTOM_PAYMENT_METHOD_LIMIT
                && methods.stream().noneMatch(m -> m.getId().equals(user.getUnlockedPaymentMethodId()));
        return new PaymentMethodListResponse(responses, limit, canCreate, canUnlock);
    }

    /**
     * {@code POST /api/v1/payment-methods} (§16.2) — race-safe limit (§3.2).
     *
     * <ol>
     *   <li>{@code SELECT … FROM users WHERE id = ? FOR UPDATE} — the
     *       serialization point. A concurrent create, or a concurrent premium
     *       toggle, blocks here until this transaction ends.</li>
     *   <li>{@code now} is read <strong>after</strong> the lock (§3.1's clock
     *       rule).</li>
     *   <li>Free user: live count (locked included) must be below the limit.</li>
     *   <li>Name rules, then INSERT with {@code created_at = updated_at = now}.</li>
     * </ol>
     */
    @Transactional
    public PaymentMethodResponse createPaymentMethod(UUID userId, CreatePaymentMethodRequest request) {
        User user = lockUser(userId);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);

        if (!user.isPremium()
                && paymentMethodRepository.countByUserIdAndDeletedAtIsNull(userId) >= FREE_CUSTOM_PAYMENT_METHOD_LIMIT) {
            log.info("Payment method create refused for user {}: free limit reached", userId);
            throw new PaymentMethodLimitReachedException();
        }
        String name = normalizeName(request.name());
        if (paymentMethodRepository.countLiveByUserIdAndLowerName(userId, name) > 0) {
            throw new PaymentMethodNameAlreadyExistsException();
        }

        PaymentMethod method = PaymentMethod.builder()
                .id(UUID.randomUUID())
                .userId(userId)
                .name(name)
                .createdAt(now)
                .updatedAt(now)
                .build();
        PaymentMethod saved;
        try {
            saved = entityInserter.insert(method);
        } catch (DataIntegrityViolationException ex) {
            throw translateWriteViolation(ex);
        }
        log.info("Payment method {} created for user {}", saved.getId(), userId);
        return toResponse(saved, user);
    }

    /**
     * {@code PATCH /api/v1/payment-methods/{id}} — rename (§16.3). A locked
     * method may be renamed; a case-only rename of the same row is allowed. The
     * new name shows on every past transaction because names are resolved at
     * read time (§4.3). No user lock: a rename does not change the count.
     */
    @Transactional
    public PaymentMethodResponse renamePaymentMethod(UUID userId, UUID paymentMethodId,
            UpdatePaymentMethodRequest request) {
        User user = requireUser(userId);
        PaymentMethod method = paymentMethodRepository
                .findForUpdateByIdAndUserIdAndDeletedAtIsNull(paymentMethodId, userId)
                .orElseThrow(PaymentMethodNotFoundException::new);
        String name = normalizeName(request.name());
        if (paymentMethodRepository.countLiveByUserIdAndLowerNameExcludingId(userId, name, paymentMethodId) > 0) {
            throw new PaymentMethodNameAlreadyExistsException();
        }

        method.setName(name);
        method.setUpdatedAt(OffsetDateTime.now(ZoneOffset.UTC));
        PaymentMethod saved = flush(method);
        log.info("Payment method {} renamed for user {}", paymentMethodId, userId);
        return toResponse(saved, user);
    }

    /**
     * {@code DELETE /api/v1/payment-methods/{id}} — soft delete (§4.2, §16.4).
     * Sets {@code deleted_at = updated_at = now} and nothing else: no
     * transaction or allocation is touched, and the slot is freed at once.
     * Allowed whether locked or not. A second delete is {@code 404}.
     */
    @Transactional
    public void deletePaymentMethod(UUID userId, UUID paymentMethodId) {
        requireUser(userId);
        PaymentMethod method = paymentMethodRepository
                .findForUpdateByIdAndUserIdAndDeletedAtIsNull(paymentMethodId, userId)
                .orElseThrow(PaymentMethodNotFoundException::new);
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        method.setDeletedAt(now);
        method.setUpdatedAt(now);
        flush(method);
        log.info("Payment method {} soft-deleted for user {}", paymentMethodId, userId);
    }

    /**
     * {@code POST /api/v1/payment-methods/{id}/unlock} - ADR 0029 amendment 2.
     * A free user over the free limit keeps exactly one chosen method usable;
     * the others stay locked (and unlock again with premium).
     *
     * <ol>
     *   <li>User row {@code FOR UPDATE} - the same serialization point as
     *       create and the premium toggle.</li>
     *   <li>The method must be the caller's and live, else {@code 404}.</li>
     *   <li>Not locked (premium, at or under the limit, or already the
     *       unlocked one): idempotent {@code 200}, nothing written.</li>
     *   <li>Another <em>live</em> method already unlocked: {@code 409
     *       PAYMENT_METHOD_UNLOCK_ALREADY_USED} (no switching while free,
     *       ruling 2026-11-23). A pointer to a deleted method does not count.</li>
     *   <li>Else point {@code users.unlocked_payment_method_id} at it.</li>
     * </ol>
     */
    @Transactional
    public PaymentMethodResponse unlockPaymentMethod(UUID userId, UUID paymentMethodId) {
        User user = lockUser(userId);
        List<PaymentMethod> live = paymentMethodRepository.findLiveByUserId(userId);
        PaymentMethod method = live.stream()
                .filter(m -> m.getId().equals(paymentMethodId))
                .findFirst()
                .orElseThrow(PaymentMethodNotFoundException::new);
        if (!isLocked(user, live.size(), paymentMethodId)) {
            return toResponse(method, false);
        }
        UUID current = user.getUnlockedPaymentMethodId();
        if (current != null && live.stream().anyMatch(m -> m.getId().equals(current))) {
            log.info("Payment method unlock refused for user {}: unlock already used", userId);
            throw new PaymentMethodUnlockUnavailableException();
        }
        user.setUnlockedPaymentMethodId(paymentMethodId);
        userRepository.saveAndFlush(user);
        log.info("Payment method {} unlocked for user {}", paymentMethodId, userId);
        return toResponse(method, false);
    }

    // -------------------------------------------------------------------
    // Shared with the transaction write path
    // -------------------------------------------------------------------

    /**
     * ADR 0029 §3.1 as amended by the Project Owner on 2026-11-23 — the derived
     * lock, the one place it is computed: a custom method is locked iff the
     * owner is not premium AND holds more live custom methods than the free
     * limit ({@code NOT is_premium AND live_count > 1}). A free user with a
     * single method can always use it; a downgraded user with several has all
     * of them locked until they delete down to the limit (or upgrade). Only
     * meaningful for a live method; a deleted method is not "locked", it is
     * gone. {@code users.premium_ended_at} is still written by the premium
     * toggle but no longer feeds the lock.
     *
     * <p><strong>Amendment 2 (V22):</strong> the one method named by
     * {@code users.unlocked_payment_method_id} is exempt
     * ({@link #unlockPaymentMethod}).
     *
     * @param liveCustomMethodCount the owner's live custom methods, locked ones included
     */
    public static boolean isLocked(User owner, long liveCustomMethodCount, UUID methodId) {
        return !owner.isPremium()
                && liveCustomMethodCount > FREE_CUSTOM_PAYMENT_METHOD_LIMIT
                && !methodId.equals(owner.getUnlockedPaymentMethodId());
    }

    /**
     * ADR 0029 §5.4 — every id in {@code newIds} (the custom methods a
     * transaction write references that were <em>not</em> already on the
     * stored row) must be the caller's, live and unlocked. One query, deleted
     * rows included, owner-scoped.
     *
     * <p>Precedence is deterministic: any id that is missing, foreign or
     * deleted answers {@code 404} before any locked id answers {@code 403}.
     *
     * @param owner the caller's {@code users} row, for the lock formula
     */
    public void requireNewlySelectable(UUID userId, User owner, Collection<UUID> newIds) {
        if (newIds.isEmpty()) {
            return;
        }
        Map<UUID, PaymentMethod> found = new HashMap<>();
        for (PaymentMethod method : paymentMethodRepository.findAllByUserIdAndIdIn(userId, newIds)) {
            found.put(method.getId(), method);
        }
        for (UUID id : newIds) {
            PaymentMethod method = found.get(id);
            if (method == null || method.getDeletedAt() != null) {
                log.info("Transaction write for user {} refused: payment method {} not selectable (not found)",
                        userId, id);
                throw new PaymentMethodNotFoundException();
            }
        }
        if (owner.isPremium()) {
            return;
        }
        long liveCount = paymentMethodRepository.countByUserIdAndDeletedAtIsNull(userId);
        for (UUID id : newIds) {
            if (isLocked(owner, liveCount, id)) {
                log.info("Transaction write for user {} refused: payment method {} is locked", userId, id);
                throw new PaymentMethodLockedException();
            }
        }
    }

    // -------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------

    /**
     * ADR 0029 §4.1 steps 1–3, in order: trim (Unicode {@link String#strip()}),
     * 1–30 code points with no ISO control character ({@code 400}), not a
     * built-in label ({@code 409} — "a method with this name already exists"
     * is literally true). Step 4, the live-duplicate check, is a SQL
     * {@code lower()} query in the caller.
     *
     * <p>The reserved check folds case with {@link Locale#ROOT}; it only ever
     * compares against two ASCII words, and the database's
     * {@code chk_payment_methods_name_not_reserved} backs it.
     */
    static String normalizeName(String rawName) {
        String name = rawName == null ? "" : rawName.strip();
        int length = name.codePointCount(0, name.length());
        if (length < 1 || length > MAX_NAME_LENGTH) {
            throw PaymentRuleViolationException.invalidName(
                    "must be between 1 and " + MAX_NAME_LENGTH + " characters after trimming");
        }
        if (name.codePoints().anyMatch(Character::isISOControl)) {
            throw PaymentRuleViolationException.invalidName("must not contain control characters");
        }
        if (PaymentMethodLabels.RESERVED_LOWER_NAMES.contains(name.toLowerCase(Locale.ROOT))) {
            throw new PaymentMethodNameAlreadyExistsException();
        }
        return name;
    }

    private PaymentMethod flush(PaymentMethod method) {
        try {
            return paymentMethodRepository.saveAndFlush(method);
        } catch (DataIntegrityViolationException ex) {
            throw translateWriteViolation(ex);
        }
    }

    /**
     * {@code uq_payment_methods_user_id_lower_name} ({@code 23505}) is the real
     * race path for two concurrent same-name writes → {@code 409}. Matched by
     * full constraint name with a null-safe walk of the cause chain (the V6/V19
     * rule). Every other {@code payment_methods} constraint restates a rule
     * checked above and stays a logged {@code 500} (ADR 0029 §5.5).
     */
    private static RuntimeException translateWriteViolation(DataIntegrityViolationException ex) {
        for (Throwable cause = ex; cause != null; cause = cause.getCause()) {
            if (cause instanceof ConstraintViolationException violation) {
                String constraintName = violation.getConstraintName();
                if (constraintName != null) {
                    // contains() of the FULL name, as TransactionService does
                    // (tolerates driver quoting); no other constraint name
                    // contains this one.
                    if (constraintName.toLowerCase(Locale.ROOT).contains(UQ_LOWER_NAME)) {
                        return new PaymentMethodNameAlreadyExistsException();
                    }
                    return ex;
                }
            }
        }
        return ex;
    }

    private User lockUser(UUID userId) {
        if (userId == null) {
            throw new UnauthorizedException();
        }
        return userRepository.findForUpdateById(userId).orElseThrow(UnauthorizedException::new);
    }

    private User requireUser(UUID userId) {
        if (userId == null) {
            throw new UnauthorizedException();
        }
        return userRepository.findById(userId).orElseThrow(UnauthorizedException::new);
    }

    private PaymentMethodResponse toResponse(PaymentMethod method, User owner) {
        boolean locked = !owner.isPremium()
                && isLocked(owner, paymentMethodRepository.countByUserIdAndDeletedAtIsNull(owner.getId()),
                        method.getId());
        return toResponse(method, locked);
    }

    private static PaymentMethodResponse toResponse(PaymentMethod method, boolean locked) {
        return new PaymentMethodResponse(method.getId(), method.getName(), locked,
                method.getCreatedAt(), method.getUpdatedAt());
    }
}
