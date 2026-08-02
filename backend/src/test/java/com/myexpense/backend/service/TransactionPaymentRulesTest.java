package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.myexpense.backend.dto.request.CreateTransactionRequest;
import com.myexpense.backend.dto.request.PaymentAllocationRequest;
import com.myexpense.backend.dto.request.UpdateTransactionRequest;
import com.myexpense.backend.entity.PaymentMethod;
import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.TransactionPaymentAllocation;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.PaymentMethodLockedException;
import com.myexpense.backend.exception.PaymentMethodNotFoundException;
import com.myexpense.backend.exception.PaymentRuleViolationException;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.PaymentMethodRepository;
import com.myexpense.backend.repository.TransactionPaymentAllocationRepository;
import com.myexpense.backend.repository.UserRepository;

import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;

/**
 * ADR 0029 §2.3 (revision rule), §5.2 (effective state, allocation rules),
 * §5.3 (allocation order) and §5.4 (newly-selected matrix). Mocks only.
 */
class TransactionPaymentRulesTest {

    private static final UUID USER = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    private static final OffsetDateTime DOWNGRADE = OffsetDateTime.of(2026, 11, 20, 10, 0, 0, 0, ZoneOffset.UTC);
    private static final UUID LOCKED = UUID.fromString("00000000-0000-0000-0000-00000000000b");
    private static final UUID DELETED = UUID.fromString("00000000-0000-0000-0000-00000000000d");
    private static final UUID LIVE = UUID.fromString("00000000-0000-0000-0000-00000000000e");

    private PaymentMethodRepository methodRepository;
    private TransactionPaymentResolver resolver;
    private final User downgraded = User.builder().id(USER).premium(false).premiumEndedAt(DOWNGRADE).build();

    @BeforeEach
    void setUp() {
        methodRepository = mock(PaymentMethodRepository.class);
        PaymentMethod locked = method(LOCKED, DOWNGRADE.minusDays(1));
        PaymentMethod deleted = method(DELETED, DOWNGRADE.plusDays(1));
        deleted.setDeletedAt(DOWNGRADE.plusDays(2));
        PaymentMethod live = method(LIVE, DOWNGRADE.plusDays(1));
        when(methodRepository.findAllByUserIdAndIdIn(eq(USER), any())).thenReturn(List.of(locked, deleted, live));
        // Over the free limit, so every live custom method is locked (ruling 2026-11-23).
        when(methodRepository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(2L);
        PaymentMethodService methodService = new PaymentMethodService(methodRepository, mock(UserRepository.class),
                mock(EntityInserter.class));
        resolver = new TransactionPaymentResolver(methodService, mock(EntityInserter.class));
    }

    private static PaymentMethod method(UUID id, OffsetDateTime createdAt) {
        return PaymentMethod.builder().id(id).userId(USER).name("Card").createdAt(createdAt).updatedAt(createdAt)
                .build();
    }

    private static BigDecimal money(String value) {
        return new BigDecimal(value);
    }

    private static PaymentAllocationRequest alloc(String mode, UUID methodId, String amount) {
        return new PaymentAllocationRequest(mode, methodId, money(amount));
    }

    private static Transaction stored(PaymentMode mode, UUID methodId, String amount, int revision) {
        return Transaction.builder().id(UUID.randomUUID()).userId(USER).title("Dinner").amount(money(amount))
                .paymentMode(mode).paymentMethodId(methodId).paymentAllocationRevision(revision).build();
    }

    private static TransactionPaymentView customView(UUID methodId) {
        return new TransactionPaymentView(methodId, "Card", List.of());
    }

    private static TransactionPaymentView multipleView(UUID methodId) {
        return new TransactionPaymentView(null, null, List.of(
                new TransactionPaymentView.Allocation(PaymentMode.CASH, null, null, money("100.00")),
                new TransactionPaymentView.Allocation(PaymentMode.CUSTOM, methodId, "Card", money("150.00"))));
    }

    // =====================================================================
    // §5.2 — allocation array rules
    // =====================================================================

    @Test
    void allocationsSumPaiseExactly() {
        List<TransactionPaymentResolver.AllocationEntry> entries = TransactionPaymentResolver.validateAllocations(
                List.of(alloc("cash", null, "33.33"), alloc("online", null, "66.67")), money("100.00"));
        assertEquals(2, entries.size());
        assertThrows(PaymentRuleViolationException.class, () -> TransactionPaymentResolver.validateAllocations(
                List.of(alloc("cash", null, "100.00"), alloc("online", null, "149.99")), money("250.00")));
    }

    @Test
    void allocationsMustNameDistinctMethodsMatchingTheirMode() {
        assertThrows(PaymentRuleViolationException.class, () -> TransactionPaymentResolver.validateAllocations(
                List.of(alloc("cash", null, "50.00"), alloc("cash", null, "50.00")), money("100.00")));
        assertThrows(PaymentRuleViolationException.class, () -> TransactionPaymentResolver.validateAllocations(
                List.of(alloc("custom", LIVE, "50.00"), alloc("custom", LIVE, "50.00")), money("100.00")));
        assertThrows(PaymentRuleViolationException.class, () -> TransactionPaymentResolver.validateAllocations(
                List.of(alloc("custom", null, "50.00"), alloc("cash", null, "50.00")), money("100.00")));
        assertThrows(PaymentRuleViolationException.class, () -> TransactionPaymentResolver.validateAllocations(
                List.of(alloc("online", LIVE, "50.00"), alloc("cash", null, "50.00")), money("100.00")));
    }

    @Test
    void paymentFieldsMustMatchTheEffectiveMode() {
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.CASH, money("10.00"), LIVE, null));
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.CUSTOM, money("10.00"), null, null));
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.MULTIPLE, money("10.00"), null, null));
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.ONLINE, money("10.00"), null,
                List.of(alloc("cash", null, "5.00"), alloc("online", null, "5.00"))));
    }

    // =====================================================================
    // §5.4 — the newly-selected matrix
    // =====================================================================

    @Test
    void onCreateEveryReferencedMethodIsNew() {
        assertThrows(PaymentMethodLockedException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.CUSTOM, money("10.00"), LOCKED, null));
        assertThrows(PaymentMethodNotFoundException.class, () -> resolver.planForCreate(USER, downgraded,
                PaymentMode.MULTIPLE, money("10.00"), null,
                List.of(alloc("cash", null, "5.00"), alloc("custom", DELETED, "5.00"))));
        // Down to one live method: it is usable again.
        when(methodRepository.countByUserIdAndDeletedAtIsNull(USER)).thenReturn(1L);
        TransactionPaymentResolver.PaymentPlan plan = resolver.planForCreate(USER, downgraded,
                PaymentMode.CUSTOM, money("10.00"), LIVE, null);
        assertEquals(LIVE, plan.paymentMethodId());
    }

    @Test
    void aKeptLockedMethodSurvivesAnEditThatTouchesNoPaymentField() {
        Transaction row = stored(PaymentMode.CUSTOM, LOCKED, "250.00", 1);
        UpdateTransactionRequest request = new UpdateTransactionRequest();
        request.setTitle("Renamed");

        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                customView(LOCKED), request, money("250.00"));

        assertEquals(PaymentMode.CUSTOM, plan.mode());
        assertEquals(LOCKED, plan.paymentMethodId());
        assertFalse(plan.bumpRevision());
        verify(methodRepository, never()).findAllByUserIdAndIdIn(any(), any());
    }

    @Test
    void aKeptDeletedMethodMayBeResentUnchanged() {
        Transaction row = stored(PaymentMode.CUSTOM, DELETED, "250.00", 1);
        UpdateTransactionRequest request = new UpdateTransactionRequest();
        request.setPaymentMode("custom");
        request.setPaymentMethodId(DELETED);

        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                customView(DELETED), request, money("250.00"));

        assertEquals(DELETED, plan.paymentMethodId());
    }

    @Test
    void aKeptLockedMethodMayMoveIntoMultipleOnTheSameExpense() {
        Transaction row = stored(PaymentMode.CUSTOM, LOCKED, "250.00", 1);
        UpdateTransactionRequest request = new UpdateTransactionRequest();
        request.setPaymentMode("multiple");
        request.setPaymentAllocations(List.of(alloc("cash", null, "100.00"), alloc("custom", LOCKED, "150.00")));

        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                customView(LOCKED), request, money("250.00"));

        assertEquals(PaymentMode.MULTIPLE, plan.mode());
        assertNull(plan.paymentMethodId());
        assertEquals(2, plan.newAllocations().size());
        assertTrue(plan.bumpRevision());
    }

    @Test
    void aNewlySelectedLockedMethodIs403AndADeletedOneIs404() {
        Transaction row = stored(PaymentMode.CASH, null, "250.00", 1);
        UpdateTransactionRequest toLocked = new UpdateTransactionRequest();
        toLocked.setPaymentMode("custom");
        toLocked.setPaymentMethodId(LOCKED);
        assertThrows(PaymentMethodLockedException.class, () -> resolver.planForUpdate(USER, downgraded, row,
                TransactionPaymentView.builtIn(), toLocked, money("250.00")));

        UpdateTransactionRequest toDeleted = new UpdateTransactionRequest();
        toDeleted.setPaymentMode("custom");
        toDeleted.setPaymentMethodId(DELETED);
        assertThrows(PaymentMethodNotFoundException.class, () -> resolver.planForUpdate(USER, downgraded, row,
                TransactionPaymentView.builtIn(), toDeleted, money("250.00")));
    }

    /** Once a save removed the locked method, adding it back is "new" and refused. */
    @Test
    void aRemovedThenReAddedLockedMethodIsRefused() {
        Transaction custom = stored(PaymentMode.CUSTOM, LOCKED, "250.00", 1);
        UpdateTransactionRequest toCash = new UpdateTransactionRequest();
        toCash.setPaymentMode("cash");
        TransactionPaymentResolver.PaymentPlan removed = resolver.planForUpdate(USER, downgraded, custom,
                customView(LOCKED), toCash, money("250.00"));
        resolver.applyFields(removed, custom);
        assertEquals(PaymentMode.CASH, custom.getPaymentMode());
        assertNull(custom.getPaymentMethodId());

        UpdateTransactionRequest back = new UpdateTransactionRequest();
        back.setPaymentMode("custom");
        back.setPaymentMethodId(LOCKED);
        assertThrows(PaymentMethodLockedException.class, () -> resolver.planForUpdate(USER, downgraded, custom,
                TransactionPaymentView.builtIn(), back, money("250.00")));
    }

    // =====================================================================
    // §5.2 effective state + §2.3 revision rule
    // =====================================================================

    @Test
    void changingTheAmountOfAMultipleRowRequiresAllocations() {
        Transaction row = stored(PaymentMode.MULTIPLE, null, "250.00", 1);
        UpdateTransactionRequest amountOnly = new UpdateTransactionRequest();
        amountOnly.setAmount(money("300.00"));
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForUpdate(USER, downgraded, row,
                multipleView(LOCKED), amountOnly, money("300.00")));

        UpdateTransactionRequest modeOnly = new UpdateTransactionRequest();
        modeOnly.setPaymentMode("multiple");
        modeOnly.setAmount(money("300.00"));
        assertThrows(PaymentRuleViolationException.class, () -> resolver.planForUpdate(USER, downgraded, row,
                multipleView(LOCKED), modeOnly, money("300.00")));
    }

    @Test
    void replacingTheSetBumpsAndKeepingItDoesNot() {
        Transaction row = stored(PaymentMode.MULTIPLE, null, "250.00", 2);
        UpdateTransactionRequest replace = new UpdateTransactionRequest();
        replace.setPaymentAllocations(List.of(alloc("cash", null, "50.00"), alloc("custom", LOCKED, "200.00")));
        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                multipleView(LOCKED), replace, money("250.00"));
        assertTrue(plan.bumpRevision());
        resolver.applyFields(plan, row);
        assertEquals(3, row.getPaymentAllocationRevision());

        Transaction same = stored(PaymentMode.MULTIPLE, null, "250.00", 2);
        UpdateTransactionRequest keep = new UpdateTransactionRequest();
        keep.setPaymentMode("multiple");
        TransactionPaymentResolver.PaymentPlan kept = resolver.planForUpdate(USER, downgraded, same,
                multipleView(LOCKED), keep, money("250.00"));
        assertFalse(kept.bumpRevision());
        assertNull(kept.newAllocations());
    }

    @Test
    void leavingMultipleBumpsWithNoNewRows() {
        Transaction row = stored(PaymentMode.MULTIPLE, null, "250.00", 1);
        UpdateTransactionRequest toCash = new UpdateTransactionRequest();
        toCash.setPaymentMode("cash");
        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                multipleView(LOCKED), toCash, money("250.00"));
        assertTrue(plan.bumpRevision());
        assertNull(plan.newAllocations());
    }

    @Test
    void aSingleModeChangeDoesNotBump() {
        Transaction row = stored(PaymentMode.CASH, null, "250.00", 4);
        UpdateTransactionRequest toOnline = new UpdateTransactionRequest();
        toOnline.setPaymentMode("online");
        TransactionPaymentResolver.PaymentPlan plan = resolver.planForUpdate(USER, downgraded, row,
                TransactionPaymentView.builtIn(), toOnline, money("250.00"));
        assertFalse(plan.bumpRevision());
        resolver.applyFields(plan, row);
        assertEquals(4, row.getPaymentAllocationRevision());
    }

    // =====================================================================
    // §5.3 — allocation order, and the UUID trap
    // =====================================================================

    @Test
    void allocationsAreOrderedCashOnlineThenCustomByNameThenIdString() {
        UUID high = UUID.fromString("80000000-0000-0000-0000-000000000000"); // negative msb: compareTo puts it FIRST
        UUID low = UUID.fromString("10000000-0000-0000-0000-000000000000");
        UUID txn = UUID.randomUUID();
        TransactionPaymentAllocationRepository allocations = mock(TransactionPaymentAllocationRepository.class);
        when(allocations.findCurrentByTransactionIdIn(any())).thenReturn(List.of(
                allocation(txn, PaymentMode.CUSTOM, high, "10.00"),
                allocation(txn, PaymentMode.ONLINE, null, "20.00"),
                allocation(txn, PaymentMode.CUSTOM, low, "30.00"),
                allocation(txn, PaymentMode.CASH, null, "40.00")));
        PaymentMethodRepository methods = mock(PaymentMethodRepository.class);
        when(methods.findAllByUserIdAndIdIn(eq(USER), any())).thenReturn(List.of(
                PaymentMethod.builder().id(high).userId(USER).name("card").build(),
                PaymentMethod.builder().id(low).userId(USER).name("Card").build()));
        Transaction row = Transaction.builder().id(txn).userId(USER).paymentMode(PaymentMode.MULTIPLE).build();

        Map<UUID, TransactionPaymentView> views = new TransactionPaymentReader(allocations, methods)
                .readAll(USER, List.of(row));

        List<TransactionPaymentView.Allocation> ordered = views.get(txn).allocations();
        assertEquals(PaymentMode.CASH, ordered.get(0).paymentMode());
        assertEquals(PaymentMode.ONLINE, ordered.get(1).paymentMode());
        assertEquals(low, ordered.get(2).paymentMethodId());
        assertEquals(high, ordered.get(3).paymentMethodId());
        assertTrue(high.compareTo(low) < 0, "the trap this ordering avoids");
    }

    @Test
    void aBuiltInPageIssuesNoQuery() {
        TransactionPaymentAllocationRepository allocations = mock(TransactionPaymentAllocationRepository.class);
        PaymentMethodRepository methods = mock(PaymentMethodRepository.class);
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(USER).paymentMode(PaymentMode.CASH)
                .build();
        TransactionPaymentView view = new TransactionPaymentReader(allocations, methods).read(USER, row);
        assertTrue(view.allocations().isEmpty());
        verify(allocations, never()).findCurrentByTransactionIdIn(any());
        verify(methods, never()).findAllByUserIdAndIdIn(any(), any());
    }

    private static TransactionPaymentAllocation allocation(UUID txn, PaymentMode mode, UUID methodId, String amount) {
        return TransactionPaymentAllocation.builder().id(UUID.randomUUID()).transactionId(txn).revision(1)
                .paymentMode(mode).paymentMethodId(methodId).amount(money(amount)).build();
    }

    // =====================================================================
    // Request validation — removed fields and 'both'
    // =====================================================================

    @Test
    void retiredFieldsAndBothAreValidationErrors() {
        Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

        CreateTransactionRequest withCash = create("cash", null, new BigDecimal("100.00"));
        assertTrue(fields(validator.validate(withCash)).contains("cashAmount"));

        CreateTransactionRequest both = create("both", null, null);
        assertTrue(fields(validator.validate(both)).contains("paymentMode"));

        CreateTransactionRequest oneAllocation = create("multiple",
                List.of(alloc("cash", null, "100.00")), null);
        assertTrue(fields(validator.validate(oneAllocation)).contains("paymentAllocations"));

        assertTrue(validator.validate(create("cash", null, null)).isEmpty());

        UpdateTransactionRequest update = new UpdateTransactionRequest();
        update.setVersion(1);
        update.setOnlineAmount(new BigDecimal("50.00"));
        assertTrue(fields(validator.validate(update)).contains("onlineAmount"));
    }

    private static CreateTransactionRequest create(String mode, List<PaymentAllocationRequest> allocations,
            Object cashAmount) {
        return new CreateTransactionRequest(null, "Lunch", null, java.time.LocalDate.of(2026, 11, 22), "12:30",
                money("100.00"), "expense", "personal", null, mode, null, allocations, cashAmount, null, null, null,
                null, null);
    }

    private static <T> Set<String> fields(Set<ConstraintViolation<T>> violations) {
        return violations.stream().map(v -> v.getPropertyPath().toString()).collect(java.util.stream.Collectors.toSet());
    }
}
