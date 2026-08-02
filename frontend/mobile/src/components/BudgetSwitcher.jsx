import React, { useState } from 'react';
import { Modal, Pressable, Text, View, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import Card from './Card';
import LockIcon from './LockIcon';

/**
 * A list of budgets in a centred sheet — the Dashboard dropdown and Profile's
 * "Split shares go to" picker (docs/decisions/0032-multiple-budgets-per-period.md §5).
 *
 * @param {{
 *   visible: boolean,
 *   title: string,
 *   options: Array<{ id: string | null, label: string, locked?: boolean }>,
 *   selectedId: string | null,
 *   onSelect: (id: string | null) => void,
 *   onClose: () => void,
 *   createLabel?: string | null,
 *   onCreate?: (() => void) | null,
 * }} props `id: null` is the default budget.
 */
export function BudgetOptionsModal({
  visible,
  title,
  options,
  selectedId,
  onSelect,
  onClose,
  createLabel = null,
  onCreate = null,
}) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="none">
        <Pressable onPress={() => {}}>
          <Card style={styles.card}>
            <Text style={styles.title}>{title}</Text>
            {options.map((option) => {
              const isSelected = option.id === selectedId;
              return (
                <Pressable
                  key={option.id ?? 'default'}
                  style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                  onPress={() => onSelect(option.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    style={[styles.optionText, isSelected && styles.optionTextSelected]}
                    numberOfLines={1}
                  >
                    {option.label}
                  </Text>
                  {option.locked ? <LockIcon size={12} style={styles.lock} /> : null}
                  {isSelected ? <Text style={styles.check}>✓</Text> : null}
                </Pressable>
              );
            })}
            {createLabel && onCreate ? (
              <Pressable
                style={({ pressed }) => [styles.option, styles.createRow, pressed && styles.pressed]}
                onPress={onCreate}
                accessibilityRole="button"
              >
                <Text style={styles.createText}>+ {createLabel}</Text>
              </Pressable>
            ) : null}
          </Card>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * The right side of the Dashboard's "MONTHLY BUDGET" line.
 *
 * - One budget: the period label (e.g. "November 2026"), plus a "+" for a
 *   premium user to add a budget.
 * - Two or more: the selected budget's label with a ▾; tapping opens the list
 *   (with "New budget" for a premium user).
 *
 * @param {{
 *   label: string,
 *   options: Array<{ id: string | null, label: string, locked?: boolean }>,
 *   selectedId: string | null,
 *   canCreate: boolean,
 *   onSelect: (id: string | null) => void,
 *   onCreate: () => void,
 * }} props
 */
function BudgetSwitcher({ label, options, selectedId, canCreate, onSelect, onCreate }) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const [isOpen, setIsOpen] = useState(false);
  const hasChoice = options.length > 1;

  if (!hasChoice) {
    return (
      <View style={styles.inline}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {canCreate ? (
          <Pressable
            onPress={onCreate}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Add a budget"
            style={styles.plus}
          >
            <Text style={styles.plusText}>+</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Pressable
        onPress={() => setIsOpen(true)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Budget: ${label}. Change budget`}
        style={styles.inline}
      >
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.caret}>▾</Text>
      </Pressable>
      <BudgetOptionsModal
        visible={isOpen}
        title="Budgets"
        options={options}
        selectedId={selectedId}
        onSelect={(id) => {
          setIsOpen(false);
          onSelect(id);
        }}
        onClose={() => setIsOpen(false)}
        createLabel={canCreate ? 'New budget' : null}
        onCreate={
          canCreate
            ? () => {
                setIsOpen(false);
                onCreate();
              }
            : null
        }
      />
    </>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    inline: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 1,
    },
    label: {
      flexShrink: 1,
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
    },
    caret: {
      marginLeft: theme.space.xs,
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
    },
    plus: {
      marginLeft: theme.space.sm,
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.color.background.surfaceAlt,
    },
    plusText: {
      color: theme.color.accent.text,
      fontSize: theme.type.body.fontSize,
      fontWeight: theme.type.bodyLg.fontWeight,
    },
    backdrop: {
      flex: 1,
      backgroundColor: theme.color.overlay.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: theme.space.xl,
    },
    card: {
      width: '100%',
      maxWidth: 360,
    },
    title: {
      color: theme.color.text.primary,
      fontSize: theme.type.h2.fontSize,
      lineHeight: theme.type.h2.lineHeight,
      fontWeight: theme.type.h2.fontWeight,
      marginBottom: theme.space.md,
    },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: theme.space.md,
    },
    pressed: {
      opacity: 0.6,
    },
    optionText: {
      flex: 1,
      color: theme.color.text.primary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
    },
    optionTextSelected: {
      fontWeight: theme.type.bodyLg.fontWeight,
    },
    lock: {
      marginLeft: theme.space.xs,
    },
    check: {
      marginLeft: theme.space.sm,
      color: theme.color.accent.text,
      fontSize: theme.type.body.fontSize,
    },
    createRow: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.color.border.subtle,
      marginTop: theme.space.xs,
    },
    createText: {
      color: theme.color.accent.text,
      fontSize: theme.type.body.fontSize,
      fontWeight: theme.type.bodyLg.fontWeight,
    },
  });
}

export default BudgetSwitcher;
