import React from 'react';
import { View, Text, FlatList, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/useTheme';
import { getTabBarTopEdge } from '../../theme/layout';
import { useTransactionHistoryPeriods } from '../../hooks/useTransactionHistory';
import { formatDateRange } from '../../utils/statistics';
import ScreenHeader from '../../components/ScreenHeader';
import Card from '../../components/Card';
import ListItem from '../../components/ListItem';
import IconBadge from '../../components/IconBadge';
import InlineMessage from '../../components/InlineMessage';

/**
 * Transaction History (Project Owner request, 2026-11-30) — reached from
 * Profile's "Transaction History" row. Lists the user's periods, oldest first:
 * a whole calendar month reads "November 2026", any other range
 * "5th Nov to 5th Dec" (utils/transactionHistory.js). Tapping one opens
 * TransactionHistoryPeriod with that range.
 */
function TransactionHistoryScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const styles = createStyles(theme, insets);
  const { periods, isLoading, hasLoaded, loadError, reload } = useTransactionHistoryPeriods();

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Transaction History" onBack={() => navigation.goBack()} />

      <FlatList
        removeClippedSubviews={false}
        data={periods}
        keyExtractor={(item) => item.key}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          hasLoaded && loadError ? <InlineMessage message={loadError} onRetry={reload} /> : null
        }
        ListEmptyComponent={
          <PeriodsPlaceholder
            styles={styles}
            hasLoaded={hasLoaded}
            isLoading={isLoading}
            loadError={loadError}
            onRetry={reload}
          />
        }
        renderItem={({ item }) => (
          <Card style={styles.periodCard}>
            <ListItem
              title={item.label}
              subtitle={formatDateRange(item.startDate, item.endDate)}
              trailingText="›"
              onPress={() =>
                navigation.navigate('TransactionHistoryPeriod', {
                  label: item.label,
                  dateFrom: item.startDate,
                  dateTo: item.endDate,
                  // ADR 0032: a named budget's own rows; null = default budget.
                  budgetPeriodId: item.name ? item.budgetPeriodId : null,
                })
              }
            />
          </Card>
        )}
      />
    </View>
  );
}

function PeriodsPlaceholder({ styles, hasLoaded, isLoading, loadError, onRetry }) {
  if (!hasLoaded && isLoading) {
    return <Text style={styles.statusText}>Loading periods…</Text>;
  }
  if (!hasLoaded && loadError) {
    return <InlineMessage message={loadError} onRetry={onRetry} />;
  }
  if (!hasLoaded) {
    return null;
  }
  return (
    <View style={styles.emptyState}>
      <IconBadge glyph="₹" tone="neutral" size="large" />
      <Text style={styles.emptyStateText}>No transaction history yet.</Text>
    </View>
  );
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
    periodCard: {
      marginBottom: theme.space.md,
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

export default TransactionHistoryScreen;
