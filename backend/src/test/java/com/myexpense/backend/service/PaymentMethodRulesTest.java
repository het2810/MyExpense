package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import com.myexpense.backend.dto.request.CreatePaymentMethodRequest;
import com.myexpense.backend.dto.response.PaymentMethodListResponse;
import com.myexpense.backend.dto.response.PaymentMethodResponse;
import com.myexpense.backend.entity.PaymentMethod;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.PaymentMethodLimitReachedException;
import com.myexpense.backend.exception.PaymentMethodLockedException;
import com.myexpense.backend.exception.PaymentMethodNameAlreadyExistsException;
import com.myexpense.backend.exception.PaymentMethodNotFoundException;
import com.myexpense.backend.exception.PaymentMethodUnlockUnavailableException;
import com.myexpense.backend.exception.PaymentRuleViolationException;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.PaymentMethodRepository;
import com.myexpense.backend.repository.UserRepository;

/**
 * ADR 0029 §3 (lock and limit) and §4.1 (name rules). Mocks only — no Spring,
 * no database.
 *
 * <p>The real two-thread race (two concurrent creates for a free user → one
 * {@code 201}, one {@code 403}) needs PostgreSQL's row lock and is item 1 of
 * the ADR's §10 checklist. What is provable here is the ordering that makes it
 * race-safe: the {@code FOR UPDATE} read happens before the count, and the
 * count decides.
 */
class PaymentMethodRulesTest {

    private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    private static final OffsetDateTime DOWNGRADE = OffsetDateTime.of(2026, 11, 20, 10, 0, 0, 0, ZoneOffset.UTC);

    private PaymentMethodRepository repository;
    private UserRepository userRepository;
    private EntityInserter entityInserter;
    private PaymentMethodService service;

    @BeforeEach
    void setUp() {
        repository = mock(PaymentMethodRepository.class);
        userRepository = mock(UserRepository.class);
        entityInserter = mock(EntityInserter.class);
        when(entityInserter.insert(any(PaymentMethod.class))).thenAnswer(invocation -> invocation.getArgument(0));
        service = new PaymentMethodService(repository, userRepository, entityInserter);
    }

    private static User user(boolean premium, OffsetDateTime premiumEndedAt) {
        return User.builder().id(USER).premium(premium).premiumEndedAt(premiumEndedAt).build();
    }

    private static PaymentMethod method(UUID id, OffsetDateTime createdAt) {
        return PaymentMethod.builder().id(id).userId(USER).name("Card").createdAt(createdAt).updatedAt(createdAt)
                .build();
    }

    // =====================================================================
    // §3.1 — the derived lock
    // =====================================================================

    /** Ruling 2026-11-23: a free user's single custom method is always usable, even after a downgrade. */
    @Test
    void aFreeUserWithOneMethodIsUnlockedEvenAfterADowngrade() {
        assertFalse(PaymentMethodService.isLocked(user(false, null), 1, UUID.randomUUID()));
        assertFalse(PaymentMethodService.isLocked(user(false, DOWNGRADE), 1, UUID.randomUUID()));
    }

    @Test
    void premiumUnlocksEverything() {
        assertFalse(PaymentMethodService.isLocked(user(true, DOWNGRADE), 5, UUID.randomUUID()));
    }

    @Test
    void aFreeUserOverTheLimitHasEveryMethodLocked() {
        assertTrue(PaymentMethodService.isLocked(user(false, DOWNGRADE), 2, UUID.randomUUID()));
        assertTrue(PaymentMethodService.isLocked(user(false, DOWNGRADE), 5, UUID.randomUUID()));
    }

    // =====================================================================
    // §3.2 — the limit, under the user-row lock
    // =====================================================================

    @Test
    void theUserRowIsLockedBeforeTheLimitIsCounted() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user(false, null)));
        when(repository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(0L);

        PaymentMethodResponse created = service.createPaymentMethod(USER, new CreatePaymentMethodRequest("  Card "));

        InOrder order = inOrder(userRepository, repository, entityInserter);
        order.verify(userRepository).findForUpdateById(USER);
        order.verify(repository).countByUserIdAndDeletedAtIsNull(USER);
        order.verify(entityInserter).insert(any(PaymentMethod.class));
        verify(userRepository, never()).findById(any());
        assertEquals("Card", created.name());
        assertFalse(created.locked());
        assertEquals(created.createdAt(), created.updatedAt());
    }

    @Test
    void aFreeUserWithOneLiveMethodIsAtTheLimit() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user(false, null)));
        when(repository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(1L);

        assertThrows(PaymentMethodLimitReachedException.class,
                () -> service.createPaymentMethod(USER, new CreatePaymentMethodRequest("Wallet")));
        verify(entityInserter, never()).insert(any());
    }

    /** Ruling 4: locked rows count — the count is of live rows, locked or not. */
    @Test
    void lockedMethodsCountTowardTheFreeLimit() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user(false, DOWNGRADE)));
        when(repository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(5L);

        assertThrows(PaymentMethodLimitReachedException.class,
                () -> service.createPaymentMethod(USER, new CreatePaymentMethodRequest("Wallet")));
    }

    @Test
    void premiumHasNoLimit() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user(true, null)));

        service.createPaymentMethod(USER, new CreatePaymentMethodRequest("Wallet"));

        verify(repository, never()).countByUserIdAndDeletedAtIsNull(any());
        verify(entityInserter).insert(any(PaymentMethod.class));
    }

    @Test
    void aLiveDuplicateNameIsAConflict() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user(true, null)));
        when(repository.countLiveByUserIdAndLowerName(eq(USER), anyString())).thenReturn(1L);

        assertThrows(PaymentMethodNameAlreadyExistsException.class,
                () -> service.createPaymentMethod(USER, new CreatePaymentMethodRequest("card")));
        verify(entityInserter, never()).insert(any());
    }

    @Test
    void theListReportsTheLimitAndAllLockedRowsWhenOverTheFreeLimit() {
        when(userRepository.findById(USER)).thenReturn(Optional.of(user(false, DOWNGRADE)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(
                method(UUID.randomUUID(), DOWNGRADE.minusDays(3)),
                method(UUID.randomUUID(), DOWNGRADE.minusDays(2)),
                method(UUID.randomUUID(), DOWNGRADE.minusDays(1))));

        PaymentMethodListResponse list = service.listPaymentMethods(USER);

        assertEquals(1, list.customMethodLimit());
        assertFalse(list.canCreate());
        assertTrue(list.paymentMethods().stream().allMatch(PaymentMethodResponse::locked));
    }

    /** The reported case: premium user makes one method, downgrades — it stays usable. */
    @Test
    void aDowngradedUserWithOneMethodSeesItUnlocked() {
        when(userRepository.findById(USER)).thenReturn(Optional.of(user(false, DOWNGRADE)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(UUID.randomUUID(), DOWNGRADE.minusDays(1))));

        PaymentMethodListResponse list = service.listPaymentMethods(USER);

        assertFalse(list.canCreate());
        assertFalse(list.paymentMethods().get(0).locked());
    }

    @Test
    void premiumListHasNoLimit() {
        when(userRepository.findById(USER)).thenReturn(Optional.of(user(true, null)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(UUID.randomUUID(), DOWNGRADE)));

        PaymentMethodListResponse list = service.listPaymentMethods(USER);

        assertNull(list.customMethodLimit());
        assertTrue(list.canCreate());
    }

    // =====================================================================
    // §4.1 — names
    // =====================================================================

    @Test
    void namesAreTrimmedAndBoundedByCodePoints() {
        assertEquals("Card", PaymentMethodService.normalizeName("\t Card  "));
        assertEquals("x".repeat(30), PaymentMethodService.normalizeName("x".repeat(30)));
        // 30 emoji are 60 UTF-16 units but 30 characters, like varchar(30).
        String thirtyEmoji = "💳".repeat(30);
        assertEquals(thirtyEmoji, PaymentMethodService.normalizeName(thirtyEmoji));
        assertThrows(PaymentRuleViolationException.class, () -> PaymentMethodService.normalizeName("x".repeat(31)));
        assertThrows(PaymentRuleViolationException.class, () -> PaymentMethodService.normalizeName("   "));
    }

    @Test
    void controlCharactersAreRejected() {
        assertThrows(PaymentRuleViolationException.class, () -> PaymentMethodService.normalizeName("Ca\u0000rd"));
        assertThrows(PaymentRuleViolationException.class, () -> PaymentMethodService.normalizeName("Ca\u0085rd"));
    }

    @Test
    void onlyCashAndAccountAreReserved() {
        assertThrows(PaymentMethodNameAlreadyExistsException.class, () -> PaymentMethodService.normalizeName("cash"));
        assertThrows(PaymentMethodNameAlreadyExistsException.class,
                () -> PaymentMethodService.normalizeName(" ACCOUNT "));
        assertEquals("Online", PaymentMethodService.normalizeName("Online"));
        assertEquals("Multiple", PaymentMethodService.normalizeName("Multiple"));
    }

    // =====================================================================
    // §5.4 — newly selected methods
    // =====================================================================

    @Test
    void aNewlySelectedMethodMustBeLiveOwnedAndUnlocked() {
        UUID live = UUID.randomUUID();
        UUID deleted = UUID.randomUUID();
        UUID locked = UUID.randomUUID();
        UUID foreign = UUID.randomUUID();
        PaymentMethod deletedMethod = method(deleted, DOWNGRADE.plusDays(1));
        deletedMethod.setDeletedAt(DOWNGRADE.plusDays(2));
        when(repository.findAllByUserIdAndIdIn(eq(USER), any())).thenReturn(List.of(
                method(live, DOWNGRADE.plusDays(1)), deletedMethod, method(locked, DOWNGRADE.minusDays(1))));
        User downgraded = user(false, DOWNGRADE);

        when(repository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(1L);
        service.requireNewlySelectable(USER, downgraded, Set.of(live));
        when(repository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(2L);
        assertThrows(PaymentMethodNotFoundException.class,
                () -> service.requireNewlySelectable(USER, downgraded, Set.of(deleted)));
        assertThrows(PaymentMethodNotFoundException.class,
                () -> service.requireNewlySelectable(USER, downgraded, Set.of(foreign)));
        assertThrows(PaymentMethodLockedException.class,
                () -> service.requireNewlySelectable(USER, downgraded, Set.of(locked)));
        // 404 wins over 403, whatever the iteration order.
        assertThrows(PaymentMethodNotFoundException.class,
                () -> service.requireNewlySelectable(USER, downgraded, Set.of(locked, foreign)));
    }

    @Test
    void nothingNewMeansNoQuery() {
        service.requireNewlySelectable(USER, user(false, DOWNGRADE), Set.of());
        verify(repository, never()).findAllByUserIdAndIdIn(any(), any());
    }

    // =====================================================================
    // Amendment 2 - unlock one method (V22)
    // =====================================================================

    private static User freeWithUnlocked(UUID unlocked) {
        User user = user(false, DOWNGRADE);
        user.setUnlockedPaymentMethodId(unlocked);
        return user;
    }

    @Test
    void theUnlockedMethodIsExemptAndTheOthersStayLocked() {
        UUID chosen = UUID.randomUUID();
        User user = freeWithUnlocked(chosen);
        assertFalse(PaymentMethodService.isLocked(user, 2, chosen));
        assertTrue(PaymentMethodService.isLocked(user, 2, UUID.randomUUID()));
    }

    @Test
    void unlockingALockedMethodPointsTheUserAtIt() {
        UUID credit = UUID.randomUUID();
        UUID cheque = UUID.randomUUID();
        User user = freeWithUnlocked(null);
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(credit, DOWNGRADE), method(cheque, DOWNGRADE)));

        PaymentMethodResponse response = service.unlockPaymentMethod(USER, credit);

        assertFalse(response.locked());
        assertEquals(credit, user.getUnlockedPaymentMethodId());
        verify(userRepository).saveAndFlush(user);
    }

    /** Ruling 2026-11-23: no switching while free. */
    @Test
    void aSecondUnlockWhileTheFirstIsLiveIsRefused() {
        UUID credit = UUID.randomUUID();
        UUID cheque = UUID.randomUUID();
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(freeWithUnlocked(credit)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(credit, DOWNGRADE), method(cheque, DOWNGRADE)));

        assertThrows(PaymentMethodUnlockUnavailableException.class, () -> service.unlockPaymentMethod(USER, cheque));
        verify(userRepository, never()).saveAndFlush(any());
    }

    @Test
    void deletingTheUnlockedMethodFreesTheChoice() {
        UUID deletedEarlier = UUID.randomUUID();
        UUID cheque = UUID.randomUUID();
        UUID upi = UUID.randomUUID();
        User user = freeWithUnlocked(deletedEarlier);
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(user));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(cheque, DOWNGRADE), method(upi, DOWNGRADE)));

        service.unlockPaymentMethod(USER, cheque);

        assertEquals(cheque, user.getUnlockedPaymentMethodId());
    }

    @Test
    void unlockingAnAlreadyUsableMethodWritesNothing() {
        UUID only = UUID.randomUUID();
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(freeWithUnlocked(null)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(only, DOWNGRADE)));

        assertFalse(service.unlockPaymentMethod(USER, only).locked());
        verify(userRepository, never()).saveAndFlush(any());
    }

    @Test
    void unlockingAForeignOrDeletedMethodIs404() {
        when(userRepository.findForUpdateById(USER)).thenReturn(Optional.of(freeWithUnlocked(null)));
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(UUID.randomUUID(), DOWNGRADE)));

        assertThrows(PaymentMethodNotFoundException.class, () -> service.unlockPaymentMethod(USER, UUID.randomUUID()));
    }

    @Test
    void theListOffersUnlockOnlyUntilOneIsChosen() {
        UUID credit = UUID.randomUUID();
        UUID cheque = UUID.randomUUID();
        when(repository.findLiveByUserId(USER)).thenReturn(List.of(method(credit, DOWNGRADE), method(cheque, DOWNGRADE)));

        when(userRepository.findById(USER)).thenReturn(Optional.of(freeWithUnlocked(null)));
        assertTrue(service.listPaymentMethods(USER).canUnlock());

        when(userRepository.findById(USER)).thenReturn(Optional.of(freeWithUnlocked(credit)));
        PaymentMethodListResponse list = service.listPaymentMethods(USER);
        assertFalse(list.canUnlock());
        assertFalse(list.paymentMethods().get(0).locked());
        assertTrue(list.paymentMethods().get(1).locked());
    }
}
