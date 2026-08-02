package com.myexpense.backend.service;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.myexpense.backend.entity.ChangeLog;
import com.myexpense.backend.entity.SplitExpense;
import com.myexpense.backend.entity.SplitExpenseParticipant;
import com.myexpense.backend.entity.Transaction;
import com.myexpense.backend.repository.EntityInserter;
import com.myexpense.backend.repository.TransactionRepository;
import com.myexpense.backend.repository.UserSettingsRepository;
import com.myexpense.backend.service.PersonalShareTransactionSync.Outcome;
import com.myexpense.backend.service.PersonalShareTransactionSync.SplitValues;
import com.myexpense.backend.service.SplitExpenseService.Identity;
import com.myexpense.backend.sync.ChangeLogEntityTypes;
import com.myexpense.backend.sync.ChangeSets;
import com.myexpense.backend.sync.WriteContext;

/**
 * ADR 0030 — <strong>member share rows</strong>: the transaction a split write
 * creates for a registered, non-creator participant whose
 * {@code auto_add_split_shares_enabled} setting is on, and how those rows follow
 * later edits and deletes of the split.
 *
 * <p>Kept out of {@code SplitExpenseService} and {@code SplitExpenseEditService}
 * on purpose (ADR 0030 BE-2, constitution §26): both callers only decide
 * <em>when</em> to call these methods; the rules live here.
 *
 * <h2>Rules (ADR 0030 §2)</h2>
 * <ul>
 *   <li>{@code E_r} = registered participants {@code u ≠ creator} with
 *       {@code share_r(u) > 0} ({@link #eligible}). A participant stored by
 *       contact id is never eligible.</li>
 *   <li>Create: one row per {@code u ∈ optedIn(E_1)}.</li>
 *   <li>Edit: one row per {@code u ∈ optedIn(N)}, {@code N = {u ∈ E_{r+1} :
 *       share_r(u) = 0 AND row(S, u) does not exist}} ({@link #newlyEligible}).
 *       A row that exists, even soft-deleted, is never recreated.</li>
 *   <li>The setting is read with one plain {@code SELECT} at the moment the
 *       server applies the write. Since the Project Owner ruling of 2026-11-23
 *       it is ON by default, so a user with no settings row is opted in.</li>
 * </ul>
 *
 * <h2>Security (ADR 0030 §9)</h2>
 * <p>Rows get server-generated ids; no request field can name one. Nothing here
 * returns a member's setting or row to the caller: the callers only receive
 * owner ids for the owners' own notifications. This class never logs; callers
 * log counts only.
 */
@Service
public class MemberShareTransactionService {

    private final TransactionRepository transactionRepository;
    private final UserSettingsRepository userSettingsRepository;
    private final CategorySnapshotResolver categorySnapshotResolver;
    private final EntityInserter entityInserter;
    private final ChangeLogWriter changeLogWriter;
    private final PersonalShareTransactionSync transactionSync;
    private final UserTimeZones userTimeZones;
    private final TransactionBudgetPolicy budgetPolicy;

    public MemberShareTransactionService(
            TransactionRepository transactionRepository,
            UserSettingsRepository userSettingsRepository,
            CategorySnapshotResolver categorySnapshotResolver,
            EntityInserter entityInserter,
            ChangeLogWriter changeLogWriter,
            PersonalShareTransactionSync transactionSync,
            UserTimeZones userTimeZones,
            TransactionBudgetPolicy budgetPolicy) {
        this.userTimeZones = userTimeZones;
        this.budgetPolicy = budgetPolicy;
        this.transactionRepository = transactionRepository;
        this.userSettingsRepository = userSettingsRepository;
        this.categorySnapshotResolver = categorySnapshotResolver;
        this.entityInserter = entityInserter;
        this.changeLogWriter = changeLogWriter;
        this.transactionSync = transactionSync;
    }

    // =====================================================================
    // §2.1 — pure rules
    // =====================================================================

    /** {@code share(u)} per registered participant, in participant order; contacts are skipped. */
    static Map<UUID, BigDecimal> registeredShares(List<Identity> participants, List<BigDecimal> shares) {
        Map<UUID, BigDecimal> result = new LinkedHashMap<>();
        for (int i = 0; i < participants.size(); i++) {
            UUID userId = participants.get(i).userId();
            if (userId != null) {
                result.put(userId, shares.get(i));
            }
        }
        return result;
    }

    /** {@code share_r(u)} per registered participant of a stored revision. */
    static Map<UUID, BigDecimal> registeredSharesOfRows(List<SplitExpenseParticipant> rows) {
        Map<UUID, BigDecimal> result = new LinkedHashMap<>();
        for (SplitExpenseParticipant row : rows) {
            if (row.getParticipantUserId() != null) {
                result.put(row.getParticipantUserId(), row.getAmount());
            }
        }
        return result;
    }

    /** ADR 0030 §2.1's {@code E_r}: registered, not the creator, share > 0. Order preserved. */
    static Map<UUID, BigDecimal> eligible(UUID creatorId, Map<UUID, BigDecimal> registeredShares) {
        Map<UUID, BigDecimal> result = new LinkedHashMap<>();
        for (Map.Entry<UUID, BigDecimal> entry : registeredShares.entrySet()) {
            if (!entry.getKey().equals(creatorId) && entry.getValue() != null && entry.getValue().signum() > 0) {
                result.put(entry.getKey(), entry.getValue());
            }
        }
        return result;
    }

    /**
     * ADR 0030 §2.2's {@code N} on an edit: eligible now, had no share at the
     * previous revision ({@code share_r(u) = 0}, absent or zero), and holds no
     * row of this split, live or soft-deleted.
     */
    static Map<UUID, BigDecimal> newlyEligible(Map<UUID, BigDecimal> eligibleNow,
            Map<UUID, BigDecimal> previousShares, Set<UUID> existingOwners) {
        Map<UUID, BigDecimal> result = new LinkedHashMap<>();
        for (Map.Entry<UUID, BigDecimal> entry : eligibleNow.entrySet()) {
            BigDecimal previous = previousShares.getOrDefault(entry.getKey(), BigDecimal.ZERO);
            if (previous.signum() == 0 && !existingOwners.contains(entry.getKey())) {
                result.put(entry.getKey(), entry.getValue());
            }
        }
        return result;
    }

    /** The owners of the given linked rows (live and deleted). */
    static Set<UUID> ownersOf(List<Transaction> rows) {
        Set<UUID> owners = new HashSet<>();
        for (Transaction row : rows) {
            owners.add(row.getUserId());
        }
        return owners;
    }

    /**
     * ADR 0030 §7.3 — the notification clause per owner whose linked row this
     * write created, followed or deleted, excluding the actor (who is never
     * notified). {@code outcomes} may include the creator's row.
     */
    static Map<UUID, String> transactionClauses(Map<UUID, Outcome> outcomes, Map<UUID, BigDecimal> created,
            UUID actorId) {
        Map<UUID, String> clauses = new LinkedHashMap<>();
        for (Map.Entry<UUID, Outcome> entry : outcomes.entrySet()) {
            if (entry.getValue() != Outcome.UNCHANGED && !entry.getKey().equals(actorId)) {
                clauses.put(entry.getKey(),
                        ActivitySentences.personalTransactionClause(entry.getValue() == Outcome.DELETED));
            }
        }
        for (Map.Entry<UUID, BigDecimal> entry : created.entrySet()) {
            if (!entry.getKey().equals(actorId)) {
                clauses.put(entry.getKey(), ActivitySentences.memberShareAddedClause(entry.getValue()));
            }
        }
        return clauses;
    }

    /**
     * The opted-in candidates, in canonical user-id order
     * ({@link IndividualBalanceService#compareCanonical}, PostgreSQL's unsigned
     * order — never {@link UUID#compareTo}), so two writes adding the same
     * members take their category share locks in the same order
     * (ADR 0030 §6.1 position 6).
     */
    static List<UUID> optedInInCanonicalOrder(Set<UUID> candidates, Set<UUID> disabled) {
        List<UUID> owners = new ArrayList<>();
        for (UUID candidate : candidates) {
            if (!disabled.contains(candidate)) {
                owners.add(candidate);
            }
        }
        owners.sort(IndividualBalanceService::compareCanonical);
        return owners;
    }

    // =====================================================================
    // Writes — every method joins the split write's transaction
    // =====================================================================

    /**
     * ADR 0030 §2.2/§3 — creates one member share row per opted-in candidate.
     *
     * <p>Each row: owner {@code u}, amount {@code share(u)}, the split's title
     * and date, scope/group from the split, {@code 'cash'},
     * {@code last_client_write_at = NULL}, a server-generated id
     * ({@code client_id = id}), and a category resolved into {@code u}'s own
     * taxonomy ({@link CategorySnapshotResolver#resolveForMemberShare},
     * {@code FOR SHARE}). Inserted with {@link EntityInserter} (INSERT only).
     *
     * <p>A secondary {@code change_log} create row is written only when the
     * actor owns the row (ADR 0030 §7.1); never an activity.
     *
     * @param candidates {@code optedIn} is applied here; keys must exclude the
     *                   creator and anyone who already holds a row of this split
     * @return owner → share for every row created, in creation order
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Map<UUID, BigDecimal> createForNewMembers(SplitExpense split, Map<UUID, BigDecimal> candidates,
            UUID actorId, WriteContext context, OffsetDateTime effectiveWriteAt) {
        if (candidates.isEmpty()) {
            return Map.of();
        }
        Set<UUID> disabled = new HashSet<>(
                userSettingsRepository.findUserIdsWithAutoAddSplitSharesDisabled(candidates.keySet()));
        Map<UUID, BigDecimal> created = new LinkedHashMap<>();
        // Each member's row is stamped on that member's own clock (V26).
        Map<UUID, ZoneId> zones = userTimeZones.forUsers(candidates.keySet());
        // ...and filed under that member's chosen split-share budget (ADR 0032 §4).
        Map<UUID, UUID> budgets = budgetPolicy.splitShareBudgets(candidates.keySet(), split.getSplitDate());
        for (UUID ownerId : optedInInCanonicalOrder(new LinkedHashSet<>(candidates.keySet()), disabled)) {
            BigDecimal share = candidates.get(ownerId);
            CategorySnapshot snapshot = categorySnapshotResolver.resolveForMemberShare(
                    ownerId, split.getCategoryName(), split.getParentCategoryName());
            Transaction saved = entityInserter.insert(SplitShareTransactions.newShareTransaction(
                    split, UUID.randomUUID(), ownerId, share, snapshot, null, zones.get(ownerId),
                    budgets.get(ownerId)));
            if (ownerId.equals(actorId)) {
                changeLogWriter.logApplied(ownerId, ChangeLogEntityTypes.TRANSACTION, saved.getId(),
                        ChangeLog.OPERATION_CREATE,
                        // Built with SPLIT_TRANSACTION_PAYMENT_MODE ('cash'):
                        // no custom method (ADR 0029 §6.5).
                        ChangeSets.create(TransactionService.loggedFields(saved, true,
                                TransactionPaymentView.builtIn())),
                        context, effectiveWriteAt, false);
            }
            created.put(ownerId, share);
        }
        return created;
    }

    /**
     * ADR 0030 §6.1 position 5 — every member share row of the split, live and
     * deleted, {@code FOR UPDATE ORDER BY id} (the order is PostgreSQL's). Call
     * after the ledger locks (position 4) and before any category share lock of
     * a new member (position 6).
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public List<Transaction> lockMemberRows(UUID splitExpenseId, UUID creatorId) {
        return transactionRepository.findForUpdateMemberShareRows(splitExpenseId, creatorId);
    }

    /**
     * ADR 0030 §5.2 — each locked member row follows the edit through
     * {@link PersonalShareTransactionSync#followEdit}: title, date and amount
     * by the field-level rule; <strong>category never</strong>
     * ({@code newCategory = null}); amount → 0 soft-deletes. A deleted row is
     * left exactly as it is.
     *
     * @param before   the split's old values (any owner share; replaced per row)
     * @param after    the split's new values (any owner share; replaced per row)
     * @return owner → outcome, for rows that changed only
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Map<UUID, Outcome> followEdit(List<Transaction> memberRows, SplitValues before, SplitValues after,
            Map<UUID, BigDecimal> oldShares, Map<UUID, BigDecimal> newShares, UUID actorId,
            WriteContext context, OffsetDateTime effectiveWriteAt, OffsetDateTime now) {
        Map<UUID, Outcome> outcomes = new LinkedHashMap<>();
        for (Transaction row : memberRows) {
            UUID ownerId = row.getUserId();
            Outcome outcome = transactionSync.followEdit(row,
                    before.withOwnerShare(oldShares.getOrDefault(ownerId, BigDecimal.ZERO)),
                    after.withOwnerShare(newShares.getOrDefault(ownerId, BigDecimal.ZERO)),
                    null, ownerId.equals(actorId), context, effectiveWriteAt, now);
            if (outcome != Outcome.UNCHANGED) {
                outcomes.put(ownerId, outcome);
            }
        }
        return outcomes;
    }

    /**
     * ADR 0030 §5.3 — soft-deletes every live member row with exactly
     * {@code instant} (the split's deletion instant), edited or not.
     *
     * @return owner → {@link Outcome#DELETED}, for rows actually deleted
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public Map<UUID, Outcome> softDeleteAll(List<Transaction> memberRows, UUID actorId, WriteContext context,
            OffsetDateTime effectiveWriteAt, OffsetDateTime instant) {
        Map<UUID, Outcome> outcomes = new LinkedHashMap<>();
        for (Transaction row : memberRows) {
            UUID ownerId = row.getUserId();
            if (transactionSync.softDelete(row, ownerId.equals(actorId), context, effectiveWriteAt, instant)) {
                outcomes.put(ownerId, Outcome.DELETED);
            }
        }
        return outcomes;
    }
}
