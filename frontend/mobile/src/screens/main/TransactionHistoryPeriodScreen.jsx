import React from 'react';
import { View, Text, SectionList, StyleSheet } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/useTheme';
import { getTabBarTopEdge } from '../../theme/layout';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useGroupsStore } from '../../store/useGroupsStore';
import { useTransactionHistoryPeriod } from '../../hooks/useTransactionHistory';
import { formatDateRange } from '../../utils/statistics';
import { getTransactionRowDisplay } from '../../utils/transactionRows';
import ScreenHeader from '../../components/ScreenHeader';
import ListItem from '../../components/ListItem';
import IconBadge from '../../components/IconBadge';
import InlineMessage from '../../components/InlineMessage';
import TransactionDayHeader from '../../components/TransactionDayHeader';
import { dashboardSummary } from '../../mocks/dashboardMocks';

/**
 * One Transaction History period: every transaction in the range, grouped by
 * day with the Dashboard's day headers and rows, oldest day first.
 *
 * Rows are read-only. Transaction Detail resolves its row from the Dashboard's
 * list (useTransactionDetail), which does not hold older periods, so a tap
 * here would open a "couldn't be found" screen.
 *
 * Route params: `{ label, dateFrom, dateTo, budgetPeriodId }` (dates
 * YYYY-MM-DD, inclusive; `budgetPeriodId` null = the default budget's rows,
 * otherwise that named budget's rows — ADR 0032).
 */
function TransactionHistoryPeriodScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute();
  const { label = 'Transactions', dateFrom, dateTo, budgetPeriodId = null } = route.params ?? {};
  const styles = createStyles(theme, insets);
  const paymentModeEnabled = useSettingsStore((state) => state.paymentModeEnabled);
  const groups = useGroupsStore((state) => state.groups);
  const { currencySymbol } = dashboardSummary;
  const { daySections, transactionCount, isLoading, hasLoaded, loadError, reload } =
    useTransactionHistoryPeriod({ dateFrom, dateTo, budgetPeriodId });

  return (
    <View style={styles.flex}>
      <ScreenHeader title={label} onBack={() => navigation.goBack()} />

      <SectionList
        removeClippedSubviews={false}
        sections={daySections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          dateFrom && dateTo ? (
            <Text style={styles.rangeText}>
              {formatDateRange(dateFrom, dateTo)}
              {hasLoaded ? ` • ${formatTransactionCount(transactionCount)}` : ''}
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <PeriodPlaceholder
            styles={styles}
            hasLoaded={hasLoaded}
            isLoading={isLoading}
            loadError={loadError}
            onRetry={reload}
          />
        }
        renderSectionHeader={({ section }) => (
          <TransactionDayHeader section={section} currencySymbol={currencySymbol} />
        )}
        renderItem={({ item }) => {
          const row = getTransactionRowDisplay(item, {
            groups,
            paymentModeEnabled,
            currencySymbol,
          });
          return (
            <ListItem
              leading={<IconBadge glyph={item.categoryGlyph} tone={item.categoryTone} />}
              title={item.title}
              subtitle={row.subtitle}
              badges={row.badges}
              trailingText={row.trailingText}
              trailingTone={row.trailingTone}
            />
          );
        }}
      />
    </View>
  );
}

function PeriodPlaceholder({ styles, hasLoaded, isLoading, loadError, onRetry }) {
  if (loadError) {
    return <InlineMessage message={loadError} onRetry={onRetry} />;
  }
  if (!hasLoaded && isLoading) {
    return <Text style={styles.statusText}>Loading transactions…</Text>;
  }
  if (!hasLoaded) {
    return null;
  }
  return (
    <View style={styles.emptyState}>
      <IconBadge glyph="₹" tone="neutral" size="large" />
      <Text style={styles.emptyStateText}>No transactions in this period.</Text>
    </View>
  );
}

function formatTransactionCount(count) {
  return count === 1 ? '1 transaction' : `${count} transactions`;
}

function createStyles(theme, insets) {
  return StyleSheet.create({
    flex: {
      flex: 1,
      backgroundColor: theme.color.background.base,
    },
    listContent: {
      flexGrow: 1,
      paddingHorizontal: theme.space.xl,
      paddingTop: theme.space.md,
      paddingBottom: getTabBarTopEdge(theme, insets) + theme.space.lg,
    },
    rangeText: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
      marginBottom: theme.space.sm,
    },
    statusText: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
      textAlign: 'center',
      paddingVertical: theme.space.lg,
    },
    emptyState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: theme.space.xxxl,
    },
    emptyStateText: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
      textAlign: 'center',
      marginTop: theme.space.md,
    },
  });
}

export default TransactionHistoryPeriodScreen;
