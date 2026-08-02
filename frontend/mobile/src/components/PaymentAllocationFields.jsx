import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import ListItem from './ListItem';
import Checkbox from './Checkbox';
import InlineNumberField from './InlineNumberField';
import FormMessage from './FormMessage';

/**
 * The "Multiple" editor under Add Expense's payment picker —
 * docs/ui/design-system.md §7.9.3, docs/decisions/0029-custom-payment-methods.md
 * §7.4. Replaces the old CASH AMOUNT / ONLINE AMOUNT pair.
 *
 * One row per method that can take part (Cash, Account, available custom
 * methods, plus any retained method shown greyed with its LOCKED/DELETED
 * badge): a leading `Checkbox`, the label, and — once checked — a trailing
 * `InlineNumberField` (`decimal-pad`, "0.00"). Tapping a row toggles it.
 * Under the rows, the running summary ("₹100 of ₹250 allocated · ₹150 left")
 * and the set-level error.
 *
 * Presentational only: amounts, checks, the paise-exact summary and the
 * validation copy all come from `usePaymentMethodForm`.
 *
 * @param {{
 *   rows: Array<{ key: string, label: string, availability: string,
 *     badgeStatus: 'locked' | 'deleted' | null, checked: boolean, amountText: string,
 *     error: string | null }>,
 *   onToggle: (key: string) => void,
 *   onChangeAmount: (key: string, text: string) => void,
 *   summary: { text: string, state: 'balanced' | 'left' | 'over', stateText: string } | null,
 *   error?: string | null,
 *   currencySymbol: string,
 *   style?: object,
 * }} props
 */
function PaymentAllocationFields({ rows, onToggle, onChangeAmount, summary, error, currencySymbol, style }) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <View style={[styles.container, style]}>
      {rows.map((row) => (
        <View key={row.key}>
          <ListItem
            leading={<Checkbox checked={row.checked} />}
            title={row.label}
            titleTone={row.availability === 'retained' ? 'secondary' : 'primary'}
            badges={row.badgeStatus ? [row.badgeStatus.toUpperCase()] : undefined}
            onPress={() => onToggle(row.key)}
            trailing={
              row.checked ? (
                <InlineNumberField
                  prefix={currencySymbol}
                  value={row.amountText}
                  onChangeText={(text) => onChangeAmount(row.key, text)}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                />
              ) : undefined
            }
          />
          {row.error ? <Text style={styles.rowError}>{row.error}</Text> : null}
        </View>
      ))}

      {summary ? (
        <Text style={styles.summary}>
          {summary.text}
          {' · '}
          <Text style={styles[`summary_${summary.state}`]}>{summary.stateText}</Text>
        </Text>
      ) : null}
      <FormMessage message={error} style={styles.error} />
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    container: {
      marginTop: theme.space.sm,
      backgroundColor: theme.color.background.surfaceAlt,
      borderRadius: theme.radius.md,
      paddingHorizontal: theme.space.md,
      paddingVertical: theme.space.xs,
    },
    rowError: {
      color: theme.color.status.negative,
      fontSize: theme.type.caption.fontSize,
      lineHeight: theme.type.caption.lineHeight,
      marginBottom: theme.space.xs,
    },
    summary: {
      marginTop: theme.space.sm,
      marginBottom: theme.space.xs,
      color: theme.color.text.secondary,
      fontSize: theme.type.caption.fontSize,
      lineHeight: theme.type.caption.lineHeight,
    },
    summary_balanced: {
      color: theme.color.status.positive,
    },
    summary_left: {
      color: theme.color.status.warning,
    },
    summary_over: {
      color: theme.color.status.negative,
    },
    error: {
      marginBottom: theme.space.xs,
    },
  });
}

export default PaymentAllocationFields;
