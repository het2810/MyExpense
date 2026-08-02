import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';

/**
 * "VERIFIED" / "NOT VERIFIED" chip for an email or phone (docs/decisions/
 * 0033-email-and-phone-otp-verification.md §2.9). Same chip formula as
 * ProfileScreen's PremiumBadge (`radius.sm`, `background.surfaceAlt`,
 * `type.label`), with the text in `status.success` or `status.warning`.
 *
 * @param {{ isVerified: boolean, style?: object }} props
 */
function VerificationStatusChip({ isVerified, style }) {
  const theme = useTheme();
  const styles = createStyles(theme, isVerified);
  return (
    <View style={[styles.chip, style]}>
      <Text style={styles.label}>{isVerified ? 'VERIFIED' : 'NOT VERIFIED'}</Text>
    </View>
  );
}

function createStyles(theme, isVerified) {
  return StyleSheet.create({
    chip: {
      alignSelf: 'flex-start',
      borderRadius: theme.radius.sm,
      backgroundColor: theme.color.background.surfaceAlt,
      paddingHorizontal: theme.space.sm,
      paddingVertical: theme.space.xs,
    },
    label: {
      color: isVerified ? theme.color.status.success : theme.color.status.warning,
      fontSize: theme.type.label.fontSize,
      fontWeight: theme.type.label.fontWeight,
      textTransform: theme.type.label.textTransform,
      letterSpacing: theme.type.label.letterSpacing,
    },
  });
}

export default VerificationStatusChip;
