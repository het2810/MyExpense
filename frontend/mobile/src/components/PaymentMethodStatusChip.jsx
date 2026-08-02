import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import LockIcon from './LockIcon';

/**
 * "LOCKED" / "DELETED" chip for a custom payment method —
 * docs/ui/design-system.md §7.9 (§17's lock-badge formula: `radius.sm`,
 * `background.surfaceAlt`, `space.sm`/`space.xs` padding, `type.label`).
 *
 * LOCKED reads in `accent.text` with the lock glyph — a "you could unlock
 * this" tag, the same treatment as Profile's PREMIUM chip. DELETED reads in
 * `text.tertiary`: nothing can bring it back, so it must not look like a call
 * to action. Renders nothing for an available method, so callers can pass the
 * status straight through.
 *
 * Used by the Add Expense picker and allocation rows, Transaction Detail and
 * the Payment Methods screen.
 *
 * @param {{ status: 'available' | 'locked' | 'deleted' | null | undefined, style?: object }} props
 */
function PaymentMethodStatusChip({ status, style }) {
  const theme = useTheme();
  const styles = createStyles(theme);

  if (status !== 'locked' && status !== 'deleted') {
    return null;
  }
  const isLocked = status === 'locked';
  return (
    <View style={[styles.chip, style]}>
      {isLocked ? <LockIcon size={11} style={styles.icon} /> : null}
      <Text style={[styles.text, isLocked ? styles.textLocked : styles.textDeleted]}>
        {isLocked ? 'LOCKED' : 'DELETED'}
      </Text>
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      borderRadius: theme.radius.sm,
      backgroundColor: theme.color.background.surfaceAlt,
      paddingHorizontal: theme.space.sm,
      paddingVertical: theme.space.xs,
    },
    icon: {
      marginRight: theme.space.xs,
    },
    text: {
      fontSize: theme.type.label.fontSize,
      fontWeight: theme.type.label.fontWeight,
      textTransform: theme.type.label.textTransform,
      letterSpacing: theme.type.label.letterSpacing,
    },
    textLocked: {
      color: theme.color.accent.text,
    },
    textDeleted: {
      color: theme.color.text.tertiary,
    },
  });
}

export default PaymentMethodStatusChip;
