package com.myexpense.backend.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import com.myexpense.backend.entity.Category;
import com.myexpense.backend.entity.ChangeLog;
import com.myexpense.backend.entity.PaymentMode;
import com.myexpense.backend.entity.SplitExpense;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.entity.TransactionScope;
import com.myexpense.backend.entity.TransactionType;
import com.myexpense.backend.repository.CategoryRepository;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.PaymentMethodRepository;
import com.myexpense.backend.repository.TransactionPaymentAllocationRepository;
import com.myexpense.backend.repository.TransactionRepository;
import com.myexpense.backend.repository.UserRepository;
import com.myexpense.backend.repository.UserSettingsRepository;
import com.myexpense.backend.service.PersonalShareTransactionSync.FollowPlan;
import com.myexpense.backend.service.PersonalShareTransactionSync.Outcome;
import com.myexpense.backend.service.PersonalShareTransactionSync.SplitValues;
import com.myexpense.backend.service.SplitExpenseService.Identity;
import com.myexpense.backend.sync.ChangeLogEntityTypes;
import com.myexpense.backend.sync.WriteContext;

/**
 * ADR 0030 — member share rows. Mocks and pure functions only; no Spring
 * context, no database. The database-level cases (the V21 index, replay, the
 * deadlock check) need a booted PostgreSQL and are listed as follow-up in
 * backend/README.md.
 */
class MemberShareTransactionTest {

    private static final UUID CREATOR = UUID.fromString("00000000-0000-0000-0000-0000000000a1");
    /** Signed and unsigned UUID order disagree on these two (the V11 trap). */
    private static final UUID MEMBER_HIGH = UUID.fromString("80000000-0000-0000-0000-000000000001");
    private static final UUID MEMBER_LOW = UUID.fromString("10000000-0000-0000-0000-000000000002");
    private static final UUID CONTACT = UUID.fromString("00000000-0000-0000-0000-0000000000c9");
    private static final UUID GROUP = UUID.fromString("00000000-0000-0000-0000-00000000009a");
    private static final UUID SPLIT = UUID.fromString("00000000-0000-0000-0000-00000000005e");
    private static final UUID CREATOR_CATEGORY = UUID.fromString("00000000-0000-0000-0000-0000000000f1");
    private static final OffsetDateTime NOW = OffsetDateTime.of(2026, 11, 23, 10, 0, 0, 0, ZoneOffset.UTC);

    private TransactionRepository transactionRepository;
    private UserSettingsRepository userSettingsRepository;
    private CategorySnapshotResolver categorySnapshotResolver;
    private EntityInserter entityInserter;
    private ChangeLogWriter changeLogWriter;
    private UserRepository userRepository;
    private MemberShareTransactionService service;

    private static BigDecimal money(String value) {
        return new BigDecimal(value);
    }

    @BeforeEach
    void setUp() {
        transactionRepository = mock(TransactionRepository.class);
        userSettingsRepository = mock(UserSettingsRepository.class);
        categorySnapshotResolver = mock(CategorySnapshotResolver.class);
        entityInserter = mock(EntityInserter.class);
        changeLogWriter = mock(ChangeLogWriter.class);
        userRepository = mock(UserRepository.class);
        when(entityInserter.insert(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(transactionRepository.saveAndFlush(any())).thenAnswer(invocation -> invocation.getArgument(0));
        when(transactionRepository.softDeleteSplitShare(any(), any())).thenReturn(1);
        when(categorySnapshotResolver.resolveForMemberShare(any(), any(), any())).thenAnswer(invocation ->
                new CategorySnapshot(UUID.nameUUIDFromBytes(invocation.getArgument(0).toString().getBytes()),
                        "Food", null, "fast-food-outline", "F", CategorySnapshot.EXPENSE_TONE));
        TransactionPaymentReader paymentReader = new TransactionPaymentReader(
                mock(TransactionPaymentAllocationRepository.class), mock(PaymentMethodRepository.class));
        PersonalShareTransactionSync sync = new PersonalShareTransactionSync(
                transactionRepository, changeLogWriter, paymentReader);
        service = new MemberShareTransactionService(transactionRepository, userSettingsRepository,
                categorySnapshotResolver, entityInserter, changeLogWriter, sync, new UserTimeZones(userRepository),
                mock(TransactionBudgetPolicy.class));
    }

    private static SplitExpense groupSplit() {
        return SplitExpense.builder().id(SPLIT).createdByUserId(CREATOR).groupId(GROUP).title("Dinner")
                .splitDate(LocalDate.of(2026, 11, 20)).categoryId(CREATOR_CATEGORY).categoryName("Snacks")
                .parentCategoryName("Food").build();
    }

    private static SplitExpense individualSplit() {
        return SplitExpense.builder().id(SPLIT).createdByUserId(CREATOR).groupId(null).title("Cab")
                .splitDate(LocalDate.of(2026, 11, 21)).categoryId(CREATOR_CATEGORY).categoryName("Travel")
                .build();
    }

    // =====================================================================
    // §2.1 / §2.2 — who is eligible
    // =====================================================================

    @Test
    void eligibleIsRegisteredNonCreatorWithPositiveShare() {
        List<Identity> participants = List.of(Identity.ofUser(CREATOR), Identity.ofUser(MEMBER_HIGH),
                Identity.ofContact(CONTACT), Identity.ofUser(MEMBER_LOW));
        List<BigDecimal> shares = List.of(money("300.00"), money("300.00"), money("300.00"), money("0.00"));
        Map<UUID, BigDecimal> eligible = MemberShareTransactionService.eligible(CREATOR,
                MemberShareTransactionService.registeredShares(participants, shares));
        // Creator never; contact never; zero share never.
        assertEquals(Map.of(MEMBER_HIGH, money("300.00")), eligible);
    }

    @Test
    void anEditCreatesOnlyForMembersNewlyGivenAShareWithNoRowLiveOrDeleted() {
        Map<UUID, BigDecimal> eligibleNow = new LinkedHashMap<>();
        eligibleNow.put(MEMBER_HIGH, money("200.00"));
        eligibleNow.put(MEMBER_LOW, money("100.00"));
        UUID readded = UUID.fromString("30000000-0000-0000-0000-000000000003");
        eligibleNow.put(readded, money("50.00"));

        // MEMBER_HIGH already had a share at r (setting turned on later: not retroactive).
        Map<UUID, BigDecimal> previous = Map.of(MEMBER_HIGH, money("150.00"), MEMBER_LOW, money("0.00"));
        // `readded` holds a (soft-deleted) row from before: never recreated.
        Set<UUID> existingOwners = Set.of(readded);

        assertEquals(Map.of(MEMBER_LOW, money("100.00")),
                MemberShareTransactionService.newlyEligible(eligibleNow, previous, existingOwners));
    }

    @Test
    void optedInMembersAreProcessedInPostgresUuidOrderNeverUuidCompareTo() {
        Set<UUID> candidates = new LinkedHashSet<>(List.of(MEMBER_HIGH, MEMBER_LOW));
        // UUID.compareTo is signed and would put 8000... first.
        assertTrue(MEMBER_HIGH.compareTo(MEMBER_LOW) < 0);
        assertEquals(List.of(MEMBER_LOW, MEMBER_HIGH),
                MemberShareTransactionService.optedInInCanonicalOrder(candidates, Set.of()));
        assertEquals(List.of(MEMBER_LOW),
                MemberShareTransactionService.optedInInCanonicalOrder(candidates, Set.of(MEMBER_HIGH)));
    }

    // =====================================================================
    // §3 — row contents, and the setting (default ON since 2026-11-23)
    // =====================================================================

    @Test
    void groupSplitCreatesAGroupScopedCashRowWithNoClientClock() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());

        Map<UUID, BigDecimal> created = service.createForNewMembers(groupSplit(),
                Map.of(MEMBER_HIGH, money("225.00")), CREATOR, WriteContext.NONE, NOW);

        assertEquals(Map.of(MEMBER_HIGH, money("225.00")), created);
        ArgumentCaptor<Transaction> row = ArgumentCaptor.forClass(Transaction.class);
        verify(entityInserter).insert(row.capture());
        Transaction transaction = row.getValue();
        assertEquals(MEMBER_HIGH, transaction.getUserId());
        assertEquals(0, money("225.00").compareTo(transaction.getAmount()));
        assertEquals("Dinner", transaction.getTitle());
        assertEquals(LocalDate.of(2026, 11, 20), transaction.getTxnDate());
        assertEquals(TransactionType.EXPENSE, transaction.getType());
        assertEquals(TransactionScope.GROUP, transaction.getScope());
        assertEquals(GROUP, transaction.getGroupId());
        assertEquals(PaymentMode.CASH, transaction.getPaymentMode());
        assertNull(transaction.getPaymentMethodId());
        assertNull(transaction.getLastClientWriteAt());
        assertEquals(SPLIT, transaction.getSplitExpenseId());
        assertNotNull(transaction.getId());
        assertEquals(transaction.getId(), transaction.getClientId());
        assertEquals(1, transaction.getVersion());
        // The member's own category, never the creator's.
        assertFalse(CREATOR_CATEGORY.equals(transaction.getCategoryId()));
        verify(categorySnapshotResolver).resolveForMemberShare(MEMBER_HIGH, "Snacks", "Food");
    }

    /**
     * V26 / Project Owner ruling 2026-11-30: txn_time is the moment of save on
     * each OWNER's clock. A member in London gets London time; a member who has
     * not reported a zone gets UTC (the pre-V26 behaviour).
     */
    @Test
    void eachMemberRowIsStampedOnThatMembersOwnClock() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());
        List<Object[]> reported = new java.util.ArrayList<>();
        reported.add(new Object[] { MEMBER_HIGH, "Asia/Kolkata" });
        when(userRepository.findReportedTimeZones(anyCollection())).thenReturn(reported);

        service.createForNewMembers(groupSplit(),
                Map.of(MEMBER_HIGH, money("100.00"), MEMBER_LOW, money("50.00")), CREATOR, WriteContext.NONE, NOW);

        ArgumentCaptor<Transaction> rows = ArgumentCaptor.forClass(Transaction.class);
        verify(entityInserter, org.mockito.Mockito.times(2)).insert(rows.capture());
        Map<UUID, java.time.LocalTime> times = new java.util.HashMap<>();
        rows.getAllValues().forEach(t -> times.put(t.getUserId(), t.getTxnTime()));
        assertWithinSeconds(java.time.LocalTime.now(java.time.ZoneId.of("Asia/Kolkata")), times.get(MEMBER_HIGH));
        assertWithinSeconds(java.time.LocalTime.now(ZoneOffset.UTC), times.get(MEMBER_LOW));
    }

    /** Clock-tolerant equality for "now" on a wall clock, safe across midnight. */
    private static void assertWithinSeconds(java.time.LocalTime expected, java.time.LocalTime actual) {
        long diff = Math.abs(expected.toSecondOfDay() - actual.toSecondOfDay());
        long wrapped = Math.min(diff, 24 * 60 * 60 - diff);
        assertTrue(wrapped <= 5, "expected about " + expected + " but was " + actual);
    }

    @Test
    void individualSplitRowIsPersonalWithNoGroup() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());

        service.createForNewMembers(individualSplit(), Map.of(MEMBER_LOW, money("150.00")), CREATOR,
                WriteContext.NONE, NOW);

        ArgumentCaptor<Transaction> row = ArgumentCaptor.forClass(Transaction.class);
        verify(entityInserter).insert(row.capture());
        assertEquals(TransactionScope.PERSONAL, row.getValue().getScope());
        assertNull(row.getValue().getGroupId());
    }

    /** Project Owner ruling 2026-11-23: ON by default, so "no settings row" is opted in. */
    @Test
    void aUserWithNoSettingsRowIsOptedIn() {
        // The query names only users who turned it OFF; a user with no row is absent.
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());

        Map<UUID, BigDecimal> created = service.createForNewMembers(groupSplit(),
                Map.of(MEMBER_LOW, money("100.00")), CREATOR, WriteContext.NONE, NOW);

        assertEquals(Set.of(MEMBER_LOW), created.keySet());
    }

    @Test
    void settingOffCreatesNothingForThatUser() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection()))
                .thenReturn(List.of(MEMBER_HIGH));
        Map<UUID, BigDecimal> candidates = new LinkedHashMap<>();
        candidates.put(MEMBER_HIGH, money("100.00"));
        candidates.put(MEMBER_LOW, money("100.00"));

        Map<UUID, BigDecimal> created = service.createForNewMembers(groupSplit(), candidates, CREATOR,
                WriteContext.NONE, NOW);

        assertEquals(Set.of(MEMBER_LOW), created.keySet());
        verify(entityInserter, times(1)).insert(any());
        verify(categorySnapshotResolver, never()).resolveForMemberShare(eq(MEMBER_HIGH), any(), any());
    }

    @Test
    void noCandidatesMeansNoSettingsQueryAndNoWrite() {
        assertEquals(Map.of(), service.createForNewMembers(groupSplit(), Map.of(), CREATOR, WriteContext.NONE, NOW));
        verifyNoInteractions(userSettingsRepository, entityInserter, changeLogWriter);
    }

    // =====================================================================
    // §7.1 — change log iff the actor owns the row
    // =====================================================================

    @Test
    void creatorCreatingAMemberRowWritesNoChangeLogRow() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());
        service.createForNewMembers(groupSplit(), Map.of(MEMBER_HIGH, money("100.00")), CREATOR,
                WriteContext.NONE, NOW);
        verifyNoInteractions(changeLogWriter);
    }

    @Test
    void aMemberAddingThemselvesGetsASecondaryCreateRow() {
        when(userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(anyCollection())).thenReturn(List.of());
        service.createForNewMembers(groupSplit(), Map.of(MEMBER_HIGH, money("100.00")), MEMBER_HIGH,
                WriteContext.NONE, NOW);
        verify(changeLogWriter).logApplied(eq(MEMBER_HIGH), eq(ChangeLogEntityTypes.TRANSACTION), any(),
                eq(ChangeLog.OPERATION_CREATE), any(), any(), any(), eq(false));
    }

    // =====================================================================
    // §5.2 / §5.3 — follow and delete
    // =====================================================================

    private static Transaction memberRow(UUID owner, String title, String amount, PaymentMode mode) {
        return Transaction.builder().id(UUID.randomUUID()).userId(owner).title(title)
                .txnDate(LocalDate.of(2026, 11, 20)).categoryId(UUID.randomUUID()).amount(money(amount))
                .type(TransactionType.EXPENSE).scope(TransactionScope.GROUP).groupId(GROUP)
                .paymentMode(mode).splitExpenseId(SPLIT).build();
    }

    private static final SplitValues BEFORE = new SplitValues(
            "Dinner", LocalDate.of(2026, 11, 20), CREATOR_CATEGORY, BigDecimal.ZERO);

    @Test
    void titleDateAndAmountFollowOnAMemberRowButCategoryNever() {
        Transaction row = memberRow(MEMBER_HIGH, "Dinner", "225.00", PaymentMode.CASH);
        UUID otherCreatorCategory = UUID.randomUUID();
        SplitValues after = new SplitValues("Team dinner", LocalDate.of(2026, 11, 22), otherCreatorCategory,
                BigDecimal.ZERO);
        FollowPlan plan = PersonalShareTransactionSync.plan(row,
                BEFORE.withOwnerShare(money("225.00")), after.withOwnerShare(money("300.00")));
        assertEquals(new FollowPlan(true, true, false, true, false), plan);

        UUID categoryBefore = row.getCategoryId();
        Map<UUID, Outcome> outcomes = service.followEdit(List.of(row), BEFORE, after,
                Map.of(MEMBER_HIGH, money("225.00")), Map.of(MEMBER_HIGH, money("300.00")), CREATOR,
                WriteContext.NONE, NOW, NOW);
        assertEquals(Map.of(MEMBER_HIGH, Outcome.UPDATED), outcomes);
        assertEquals("Team dinner", row.getTitle());
        assertEquals(0, money("300.00").compareTo(row.getAmount()));
        assertEquals(categoryBefore, row.getCategoryId());
        // Creator acted: no change-log row in anyone's log for the member's row.
        verifyNoInteractions(changeLogWriter);
    }

    @Test
    void aMemberEditingTheSplitLogsTheFollowOfTheirOwnRow() {
        Transaction row = memberRow(MEMBER_HIGH, "Dinner", "225.00", PaymentMode.CASH);
        SplitValues after = new SplitValues("Team dinner", BEFORE.date(), CREATOR_CATEGORY, BigDecimal.ZERO);
        service.followEdit(List.of(row), BEFORE, after, Map.of(MEMBER_HIGH, money("225.00")),
                Map.of(MEMBER_HIGH, money("225.00")), MEMBER_HIGH, WriteContext.NONE, NOW, NOW);
        verify(changeLogWriter).logApplied(eq(MEMBER_HIGH), eq(ChangeLogEntityTypes.TRANSACTION), eq(row.getId()),
                eq(ChangeLog.OPERATION_UPDATE), any(), any(), any(), eq(false));
    }

    @Test
    void aMultiplePaymentMemberRowAmountNeverFollows() {
        Transaction row = memberRow(MEMBER_HIGH, "Dinner", "225.00", PaymentMode.MULTIPLE);
        FollowPlan plan = PersonalShareTransactionSync.plan(row,
                BEFORE.withOwnerShare(money("225.00")), BEFORE.withOwnerShare(money("0.00")));
        assertEquals(FollowPlan.NONE, plan);
    }

    @Test
    void removedMemberFollowingRowIsSoftDeletedButADivergedRowIsKept() {
        Transaction following = memberRow(MEMBER_HIGH, "Dinner", "225.00", PaymentMode.CASH);
        Transaction diverged = memberRow(MEMBER_LOW, "Dinner", "250.00", PaymentMode.CASH);
        List<Transaction> rows = new ArrayList<>(List.of(following, diverged));

        Map<UUID, Outcome> outcomes = service.followEdit(rows, BEFORE, BEFORE,
                Map.of(MEMBER_HIGH, money("225.00"), MEMBER_LOW, money("225.00")), Map.of(), CREATOR,
                WriteContext.NONE, NOW, NOW);

        assertEquals(Map.of(MEMBER_HIGH, Outcome.DELETED), outcomes);
        verify(transactionRepository).softDeleteSplitShare(following.getId(), NOW);
        verify(transactionRepository, never()).softDeleteSplitShare(eq(diverged.getId()), any());
    }

    @Test
    void splitDeleteSoftDeletesEveryLiveMemberRowWithTheSplitsInstantAndSkipsDeletedOnes() {
        Transaction live = memberRow(MEMBER_HIGH, "Edited by me", "999.00", PaymentMode.CASH);
        Transaction alreadyDeleted = memberRow(MEMBER_LOW, "Dinner", "225.00", PaymentMode.CASH);
        alreadyDeleted.setDeletedAt(NOW.minusDays(1));

        Map<UUID, Outcome> outcomes = service.softDeleteAll(List.of(live, alreadyDeleted), CREATOR,
                WriteContext.NONE, NOW, NOW);

        assertEquals(Map.of(MEMBER_HIGH, Outcome.DELETED), outcomes);
        verify(transactionRepository).softDeleteSplitShare(live.getId(), NOW);
        verify(transactionRepository, never()).softDeleteSplitShare(eq(alreadyDeleted.getId()), any());
        verifyNoInteractions(changeLogWriter);
    }

    // =====================================================================
    // §7.3 — notification clauses
    // =====================================================================

    @Test
    void clausesGoToOwnersOnlyAndNeverToTheActor() {
        Map<UUID, Outcome> outcomes = new LinkedHashMap<>();
        outcomes.put(CREATOR, Outcome.UPDATED);
        outcomes.put(MEMBER_HIGH, Outcome.DELETED);
        Map<UUID, String> clauses = MemberShareTransactionService.transactionClauses(outcomes,
                Map.of(MEMBER_LOW, money("225.00")), MEMBER_HIGH);

        assertEquals(" It was also updated in your expenses.", clauses.get(CREATOR));
        assertEquals(" Your share of ₹225 was added to your expenses.", clauses.get(MEMBER_LOW));
        assertFalse(clauses.containsKey(MEMBER_HIGH));
    }

    @Test
    void memberShareAddedClauseFormatsMoneyLikeTheEffectClauses() {
        assertEquals(" Your share of ₹1,443.40 was added to your expenses.",
                ActivitySentences.memberShareAddedClause(money("1443.40")));
    }

    // =====================================================================
    // §3.3 — category resolution into the owner's taxonomy
    // =====================================================================

    private static Category category(String name, UUID parentId) {
        return Category.builder().id(UUID.randomUUID()).userId(MEMBER_HIGH).name(name).iconName("i").glyph("G")
                .parentCategoryId(parentId).build();
    }

    private CategorySnapshotResolver realResolver(CategoryRepository repository, Category misc) {
        CategoryService categoryService = mock(CategoryService.class);
        when(categoryService.resolveProtectedCategory(MEMBER_HIGH)).thenReturn(misc);
        return new CategorySnapshotResolver(repository, categoryService);
    }

    @Test
    void categoryResolvesLeafThenParentThenMisc() {
        CategoryRepository repository = mock(CategoryRepository.class);
        Category misc = category("Misc", null);
        Category food = category("Food", null);
        Category snacks = category("Snacks", food.getId());
        CategorySnapshotResolver resolver = realResolver(repository, misc);
        when(repository.findByUserIdAndParentCategoryIdIsNullAndNameIgnoreCaseAndDeletedAtIsNull(MEMBER_HIGH, "Food"))
                .thenReturn(Optional.of(food));
        when(repository.findForShareByIdAndUserIdAndDeletedAtIsNull(food.getId(), MEMBER_HIGH))
                .thenReturn(Optional.of(food));
        when(repository.findForShareByIdAndUserIdAndDeletedAtIsNull(snacks.getId(), MEMBER_HIGH))
                .thenReturn(Optional.of(snacks));
        when(repository.findByIdAndUserIdAndDeletedAtIsNull(food.getId(), MEMBER_HIGH)).thenReturn(Optional.of(food));

        // Leaf: Food › Snacks exists.
        when(repository.findByUserIdAndParentCategoryIdAndNameIgnoreCaseAndDeletedAtIsNull(
                MEMBER_HIGH, food.getId(), "Snacks")).thenReturn(Optional.of(snacks));
        CategorySnapshot leaf = resolver.resolveForMemberShare(MEMBER_HIGH, "Snacks", "Food");
        assertEquals(snacks.getId(), leaf.categoryId());
        assertEquals("Food", leaf.parentCategoryName());

        // Parent: no Snacks under Food → Food.
        when(repository.findByUserIdAndParentCategoryIdAndNameIgnoreCaseAndDeletedAtIsNull(
                MEMBER_HIGH, food.getId(), "Snacks")).thenReturn(Optional.empty());
        assertEquals(food.getId(), resolver.resolveForMemberShare(MEMBER_HIGH, "Snacks", "Food").categoryId());

        // Neither → Misc (by is_protected, never by name).
        assertEquals(misc.getId(), resolver.resolveForMemberShare(MEMBER_HIGH, "Rent", null).categoryId());
    }

    @Test
    void aConcurrentlyDeletedMatchFallsBackToMisc() {
        CategoryRepository repository = mock(CategoryRepository.class);
        Category misc = category("Misc", null);
        Category travel = category("Travel", null);
        CategorySnapshotResolver resolver = realResolver(repository, misc);
        when(repository.findByUserIdAndParentCategoryIdIsNullAndNameIgnoreCaseAndDeletedAtIsNull(MEMBER_HIGH, "Travel"))
                .thenReturn(Optional.of(travel));
        // The FOR SHARE re-read finds it deleted.
        when(repository.findForShareByIdAndUserIdAndDeletedAtIsNull(travel.getId(), MEMBER_HIGH))
                .thenReturn(Optional.empty());

        assertEquals(misc.getId(), resolver.resolveForMemberShare(MEMBER_HIGH, "Travel", null).categoryId());
    }

    @Test
    void aLeafNameIsNeverMatchedAgainstATopLevelCategory() {
        CategoryRepository repository = mock(CategoryRepository.class);
        Category misc = category("Misc", null);
        CategorySnapshotResolver resolver = realResolver(repository, misc);
        // The owner has a top-level "Snacks" but no "Food": Food › Snacks must not land on it.
        when(repository.findByUserIdAndParentCategoryIdIsNullAndNameIgnoreCaseAndDeletedAtIsNull(MEMBER_HIGH, "Food"))
                .thenReturn(Optional.empty());

        assertEquals(misc.getId(), resolver.resolveForMemberShare(MEMBER_HIGH, "Snacks", "Food").categoryId());
        verify(repository, never())
                .findByUserIdAndParentCategoryIdIsNullAndNameIgnoreCaseAndDeletedAtIsNull(MEMBER_HIGH, "Snacks");
        verify(repository, never()).findForShareByIdAndUserIdAndDeletedAtIsNull(any(), any());
    }
}
