import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import LockIcon from './LockIcon';
import PaymentMethodStatusChip from './PaymentMethodStatusChip';
import FormMessage from './FormMessage';

/**
 * Add Expense's `PAYMENT MODE` chip picker — docs/ui/design-system.md §7.9.2,
 * docs/decisions/0029-custom-payment-methods.md §7.4.
 *
 * A wrapping row of pill chips in the order the caller gives (Cash, Account,
 * available custom methods, locked custom methods, Multiple). Each option's
 * `availability` decides how it renders:
 *
 * - `'available'` — selectable; the selected chip takes the
 *   `SegmentedControl` active tokens (`accent.primary` border, `accent.text`).
 * - `'locked'` — dimmed with the lock glyph and **not selectable**; a tap is
 *   reported to `onSelect` anyway so the caller can show the upsell message
 *   (the hook does — no navigation).
 * - `'retained'` — a method the stored expense already uses that is now
 *   locked or deleted (§5.4): greyed (`text.tertiary`, `border.subtle`), with
 *   its LOCKED/DELETED chip, and still selectable during this edit.
 *
 * Presentational only: state and rules live in `usePaymentMethodForm`.
 *
 * @param {{
 *   options: Array<{ key: string, label: string, availability: 'available' | 'locked' | 'retained',
 *     badgeStatus: 'locked' | 'deleted' | null }>,
 *   selectedKey: string,
 *   onSelect: (key: string) => void,
 *   message?: string | null,
 *   messageTone?: 'negative' | 'neutral',
 *   captions?: string[],
 *   style?: object,
 * }} props `message` is the inline upsell (`'neutral'`) or error under the
 *   picker; `captions` the "no longer available for new expenses" lines.
 */
function PaymentMethodPicker({
  options,
  selectedKey,
  onSelect,
  message,
  messageTone = 'negative',
  captions = [],
  style,
}) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <View style={style}>
      <View style={styles.row}>
        {options.map((option) => {
          const isSelected = option.key === selectedKey;
          const isLocked = option.availability === 'locked';
          const isRetained = option.availability === 'retained';
          return (
            <Pressable
              key={option.key}
              onPress={() => onSelect(option.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected, disabled: isLocked }}
              accessibilityLabel={isLocked ? `${option.label}, locked` : option.label}
              style={[
                styles.chip,
                isSelected && !isRetained && styles.chipSelected,
                isRetained && isSelected && styles.chipRetainedSelected,
              ]}
            >
              {isLocked ? <LockIcon size={14} style={styles.lockIcon} /> : null}
              <Text
                numberOfLines={1}
                style={[
                  styles.chipText,
                  isSelected && !isRetained && styles.chipTextSelected,
                  (isLocked || isRetained) && styles.chipTextMuted,
                ]}
              >
                {option.label}
              </Text>
              {isRetained ? (
                <PaymentMethodStatusChip status={option.badgeStatus} style={styles.badge} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <FormMessage message={message} tone={messageTone} style={styles.message} />
      {captions.map((caption) => (
        <Text key={caption} style={styles.caption}>
          {caption}
        </Text>
      ))}
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.space.sm,
    },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: '100%',
      borderRadius: theme.radius.pill,
      borderWidth: 1,
      borderColor: theme.color.background.surfaceAlt,
      backgroundColor: theme.color.background.surfaceAlt,
      paddingHorizontal: theme.space.md,
      paddingVertical: theme.space.sm,
    },
    chipSelected: {
      borderColor: theme.color.accent.primary,
    },
    chipRetainedSelected: {
      borderColor: theme.color.border.subtle,
    },
    chipText: {
      flexShrink: 1,
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
    },
    chipTextSelected: {
      color: theme.color.accent.text,
    },
    chipTextMuted: {
      color: theme.color.text.tertiary,
    },
    lockIcon: {
      marginRight: theme.space.xs,
    },
    badge: {
      marginLeft: theme.space.xs,
      paddingVertical: 0,
    },
    message: {
      marginTop: theme.space.sm,
    },
    caption: {
      marginTop: theme.space.xs,
      color: theme.color.text.tertiary,
      fontSize: theme.type.caption.fontSize,
      lineHeight: theme.type.caption.lineHeight,
    },
  });
}

export default PaymentMethodPicker;
