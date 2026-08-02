import React from 'react';
import { ScrollView, Text, View, StyleSheet } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/useTheme';
import { useChangeDetail } from '../../hooks/useChangeDetail';
import { useChangeEntryActions } from '../../hooks/useChangeEntryActions';
import { useUserIdentity } from '../../hooks/useUserIdentity';
import { resolveSplitExpenseCounterparts } from '../../utils/splitParticipants';
import { canRestoreSettlement } from '../../utils/splitFeed';
import { useGroups } from '../../hooks/useGroups';
import { useIndividualBalances } from '../../hooks/useIndividualBalances';
import { dashboardSummary } from '../../mocks/dashboardMocks';
import ScreenHeader from '../../components/ScreenHeader';
import Card from '../../components/Card';
import InlineMessage from '../../components/InlineMessage';
import ChangeLogEntryItem from '../../components/ChangeLogEntryItem';
import PrimaryButton from '../../components/PrimaryButton';
import FormMessage from '../../components/FormMessage';

const ENTITY_LABELS = {
  transaction: 'Transaction',
  category: 'Category',
  budget_period: 'Budget',
  user_settings: 'Settings',
  contact: 'Contact',
  group: 'Group',
  split_expense: 'Split expense',
  settlement: 'Settlement',
};

/**
 * Change Detail — one change-log row, field by field
 * (docs/decisions/0027-offline-first-local-cache-and-replay-sync.md §6.6).
 * Pushed from the global Activities feed (an entry with `relatedChangeLogId`)
 * and from Transaction Detail's ACTIVITY card. Route param: `changeLogId`.
 *
 * Or, from another member's activity row (ADR 0031 §6), `subject:
 * { entityType, entityId }` plus that row's `summary` sentence: no change-log
 * entry (it belongs to whoever made the change), only the actions.
 *
 * Below the entry, what can be done with that row now
 * (docs/decisions/0031-restore-from-activity-log.md §3, `useChangeEntryActions`):
 * **Edit Expense** opens Transaction Detail (or, for a split expense, Split
 * Expense Detail) when the row is live; **Restore Expense** brings it back
 * when it was deleted.
 */
function ChangeDetailScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const styles = createStyles(theme, insets);
  const navigation = useNavigation();
  const route = useRoute();
  const { entry, isLoading, error, thisDeviceId, reload } = useChangeDetail(
    route.params?.changeLogId,
  );
  const { currencySymbol } = dashboardSummary;
  const subject = route.params?.subject ?? null;
  const actions = useChangeEntryActions(entry ?? subject);
  const entityId = entry?.entityId ?? subject?.entityId ?? null;
  const { userId } = useUserIdentity();
  const { groups } = useGroups();
  const { balances } = useIndividualBalances();
  // ADR 0031 §4: a revoked settlement is restorable only while it still fits
  // today's balance (the server enforces the same bound).
  const settlementFits =
    actions.kind !== 'settlement' ||
    canRestoreSettlement(actions.settlement, {
      me: userId,
      pairBalance:
        balances.find((row) => row.id === actions.settlement?.individualBalanceId)?.balance ?? null,
      groupMembers: groups.find((group) => group.id === actions.settlement?.groupId)?.members ?? null,
    });

  function openEditor() {
    if (actions.kind === 'transaction') {
      navigation.navigate('MainTabs', {
        screen: 'MyExpenseTab',
        params: { screen: 'TransactionDetail', params: { transactionId: entityId } },
      });
      return;
    }
    const target = splitFeedTarget(actions.splitExpense, userId);
    if (!target) {
      return;
    }
    navigation.navigate('MainTabs', {
      screen: 'SplitTab',
      params: {
        screen: 'SplitExpenseDetail',
        params: { splitExpenseId: entityId, target },
        initial: false,
      },
    });
  }

  return (
    <View style={styles.flex}>
      <ScreenHeader title={subject ? 'Details' : 'Change Details'} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        {isLoading && !entry ? <Text style={styles.status}>Loading…</Text> : null}
        <InlineMessage message={error} onRetry={reload} />
        {subject ? (
          <Card>
            <Text style={styles.label}>{(ENTITY_LABELS[subject.entityType] ?? 'Change').toUpperCase()}</Text>
            {route.params?.summary ? <Text style={styles.summary}>{route.params.summary}</Text> : null}
          </Card>
        ) : null}
        {entry ? (
          <Card>
            <Text style={styles.label}>
              {(ENTITY_LABELS[entry.entityType] ?? 'Change').toUpperCase()}
            </Text>
            <ChangeLogEntryItem
              entry={entry}
              currencySymbol={currencySymbol}
              thisDeviceId={thisDeviceId}
              isLast
            />
          </Card>
        ) : null}
        {actions.status === 'live' && actions.kind !== 'settlement' ? (
          <PrimaryButton label="Edit Expense" onPress={openEditor} style={styles.action} />
        ) : null}
        {actions.status === 'live' && actions.kind === 'settlement' ? (
          <PrimaryButton
            label="Revoke Settlement"
            tone="negative"
            onPress={actions.revoke}
            loading={actions.isWorking}
            style={styles.action}
          />
        ) : null}
        {actions.status === 'deleted' && !settlementFits ? (
          <Text style={styles.status}>
            This settlement can&apos;t be restored because the balance has already been settled since.
          </Text>
        ) : null}
        {actions.status === 'deleted' && settlementFits ? (
          <PrimaryButton
            label={actions.kind === 'settlement' ? 'Restore Settlement' : 'Restore Expense'}
            onPress={actions.restore}
            loading={actions.isWorking}
            style={styles.action}
          />
        ) : null}
        <FormMessage message={actions.error} style={styles.actionMessage} />
      </ScrollView>
    </View>
  );
}

/**
 * The feed Split Expense Detail reads the split from: its group, or the
 * viewer's own pair — the creator's first pair, or the pair whose counterpart
 * is the viewer.
 *
 * @param {object | null} splitExpense
 * @param {string | null} userId
 * @returns {{ groupId: string } | { individualBalanceId: string } | null}
 */
function splitFeedTarget(splitExpense, userId) {
  if (!splitExpense) {
    return null;
  }
  if (splitExpense.splitMode === 'group') {
    return { groupId: splitExpense.groupId };
  }
  const counterparts = resolveSplitExpenseCounterparts(splitExpense);
  const own =
    splitExpense.createdByUserId === userId
      ? counterparts[0]
      : counterparts.find((counterpart) => counterpart.counterpartUserId === userId);
  return own?.individualBalanceId ? { individualBalanceId: own.individualBalanceId } : null;
}

function createStyles(theme, insets) {
  return StyleSheet.create({
    flex: {
      flex: 1,
      backgroundColor: theme.color.background.base,
    },
    content: {
      padding: theme.space.lg,
      paddingBottom: insets.bottom + theme.space.xxxl,
    },
    status: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      marginBottom: theme.space.md,
    },
    action: {
      marginTop: theme.space.lg,
    },
    summary: {
      color: theme.color.text.primary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
    },
    actionMessage: {
      marginTop: theme.space.sm,
    },
    label: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.label.fontSize,
      fontWeight: theme.type.label.fontWeight,
      letterSpacing: theme.type.label.letterSpacing,
      marginBottom: theme.space.xs,
    },
  });
}

export default ChangeDetailScreen;
