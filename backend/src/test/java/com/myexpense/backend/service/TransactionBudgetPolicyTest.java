package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.myexpense.backend.entity.BudgetPeriod;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.User;
import com.myexpense.backend.exception.BudgetPeriodNotFoundException;
import com.myexpense.backend.exception.BudgetReadOnlyException;
import com.myexpense.backend.exception.TransactionDateOutsideBudgetException;
import com.myexpense.backend.exception.TransactionRestoreBlockedException;
import com.myexpense.backend.repository.BudgetPeriodRepository;

/** ADR 0032 §2/§4 — which budget a transaction belongs to. */
class TransactionBudgetPolicyTest {

    private static final UUID OWNER = UUID.randomUUID();
    private static final UUID HOUSE = UUID.randomUUID();
    private static final UUID DEFAULT_PERIOD = UUID.randomUUID();
    private static final LocalDate NOV_10 = LocalDate.of(2026, 11, 10);

    private final BudgetPeriodRepository repository = mock(BudgetPeriodRepository.class);
    private final TransactionBudgetPolicy policy = new TransactionBudgetPolicy(repository);

    private static User user(boolean premium) {
        return User.builder().id(OWNER).premium(premium).build();
    }

    private void givenHouse() {
        when(repository.findByIdAndUserIdAndDeletedAtIsNull(HOUSE, OWNER)).thenReturn(Optional.of(BudgetPeriod.builder()
                .id(HOUSE).userId(OWNER).name("House").periodType("custom")
                .startDate(LocalDate.of(2026, 11, 5)).endDate(LocalDate.of(2026, 12, 4))
                .amount(new BigDecimal("1000.00")).build()));
    }

    @Test
    void absentBudgetIsTheDefault() {
        assertNull(policy.resolveForCreate(user(false), null, NOV_10));
    }

    @Test
    void aDefaultPeriodIdIsStoredAsNull() {
        when(repository.findByIdAndUserIdAndDeletedAtIsNull(DEFAULT_PERIOD, OWNER)).thenReturn(Optional.of(BudgetPeriod.builder()
                .id(DEFAULT_PERIOD).userId(OWNER).build()));
        assertNull(policy.resolveForCreate(user(false), DEFAULT_PERIOD, NOV_10));
    }

    @Test
    void namedBudgetIsKeptForPremiumInsideItsDates() {
        givenHouse();
        assertEquals(HOUSE, policy.resolveForCreate(user(true), HOUSE, NOV_10));
    }

    @Test
    void unknownOrOtherUsersBudgetIsNotFound() {
        when(repository.findByIdAndUserIdAndDeletedAtIsNull(HOUSE, OWNER)).thenReturn(Optional.empty());
        assertThrows(BudgetPeriodNotFoundException.class, () -> policy.resolveForCreate(user(true), HOUSE, NOV_10));
    }

    @Test
    void namedBudgetIsReadOnlyWithoutPremium() {
        givenHouse();
        assertThrows(BudgetReadOnlyException.class, () -> policy.resolveForCreate(user(false), HOUSE, NOV_10));
    }

    @Test
    void dateOutsideNamedBudgetIsRejected() {
        givenHouse();
        assertThrows(TransactionDateOutsideBudgetException.class,
                () -> policy.resolveForCreate(user(true), HOUSE, LocalDate.of(2026, 11, 4)));
    }

    @Test
    void defaultRowsAreAlwaysWritable() {
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(OWNER).txnDate(NOV_10).build();
        assertDoesNotThrow(() -> policy.requireWritable(user(false), row, LocalDate.of(2020, 1, 1)));
    }

    @Test
    void namedRowIsReadOnlyAfterDowngrade() {
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(OWNER).txnDate(NOV_10)
                .budgetPeriodId(HOUSE).build();
        assertThrows(BudgetReadOnlyException.class, () -> policy.requireWritable(user(false), row, null));
    }

    @Test
    void namedRowDateEditMustStayInside() {
        givenHouse();
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(OWNER).txnDate(NOV_10)
                .budgetPeriodId(HOUSE).build();
        assertDoesNotThrow(() -> policy.requireWritable(user(true), row, LocalDate.of(2026, 12, 4)));
        assertThrows(TransactionDateOutsideBudgetException.class,
                () -> policy.requireWritable(user(true), row, LocalDate.of(2026, 12, 5)));
    }

    @Test
    void splitShareBudgetsMapsOnlyUsersWithAMatch() {
        UUID other = UUID.randomUUID();
        when(repository.findSplitShareBudgets(List.of(OWNER, other), NOV_10))
                .thenReturn(List.<Object[]>of(new Object[] {OWNER, HOUSE}));
        var budgets = policy.splitShareBudgets(List.of(OWNER, other), NOV_10);
        assertEquals(HOUSE, budgets.get(OWNER));
        assertNull(budgets.get(other));
    }

    @Test
    void rowOfADeletedBudgetCannotBeRestored() {
        when(repository.findByIdAndUserIdAndDeletedAtIsNull(HOUSE, OWNER)).thenReturn(Optional.empty());
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(OWNER).budgetPeriodId(HOUSE).build();
        assertThrows(TransactionRestoreBlockedException.class, () -> policy.requireRestorable(row));
    }

    @Test
    void rowOfALiveBudgetCanBeRestored() {
        givenHouse();
        Transaction row = Transaction.builder().id(UUID.randomUUID()).userId(OWNER).budgetPeriodId(HOUSE).build();
        assertDoesNotThrow(() -> policy.requireRestorable(row));
    }
}
