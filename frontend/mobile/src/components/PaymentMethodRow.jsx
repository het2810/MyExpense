import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import ListItem from './ListItem';
import PaymentMethodStatusChip from './PaymentMethodStatusChip';
import PaymentMethodNameForm from './PaymentMethodNameForm';

/**
 * One custom method on the Payment Methods screen — docs/ui/design-system.md
 * §7.9.5. Title = name, a LOCKED chip when `locked`, trailing rename and delete
 * affordances, and the inline rename form while this row is being edited.
 *
 * Glyphs ✎ and 🗑 stand in for Ionicons `create-outline`/`trash-outline`, the
 * same fallback ManageCategoryRow uses (the icon library is still unlinked).
 * A locked method can still be renamed and deleted (ADR 0029 §4.2, §5.1) —
 * deleting a locked method is how a downgraded account frees a slot.
 *
 * @param {{
 *   method: { id: string, name: string, locked: boolean },
 *   isEditing: boolean,
 *   canWrite: boolean,
 *   formError: string | null,
 *   isSaving: boolean,
 *   onStartRename: (id: string) => void,
 *   onSubmitRename: (id: string, name: string) => void,
 *   onCancel: () => void,
 *   onDelete: (method: object) => void,
 * }} props
 */
function PaymentMethodRow({
  method,
  isEditing,
  canWrite,
  formError,
  isSaving,
  onStartRename,
  onSubmitRename,
  onCancel,
  onDelete,
  onPress,
}) {
  const theme = useTheme();
  const styles = createStyles(theme);

  return (
    <View>
      <ListItem
        title={method.name}
        // ADR 0029 amendment 2: a locked row is tappable — it offers to unlock.
        onPress={method.locked && onPress ? () => onPress(method) : undefined}
        trailing={
          <View style={styles.trailing}>
            <PaymentMethodStatusChip status={method.locked ? 'locked' : 'available'} />
            {isEditing ? null : (
              <>
                <Pressable
                  onPress={() => onStartRename(method.id)}
                  disabled={!canWrite}
                  hitSlop={theme.space.sm}
                  accessibilityRole="button"
                  accessibilityLabel={`Rename ${method.name}`}
                  style={canWrite ? undefined : styles.dimmed}
                >
                  <Text style={styles.actionIcon}>✎</Text>
                </Pressable>
                <Pressable
                  onPress={() => onDelete(method)}
                  disabled={!canWrite}
                  hitSlop={theme.space.sm}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${method.name}`}
                  style={canWrite ? undefined : styles.dimmed}
                >
                  <Text style={[styles.actionIcon, styles.deleteIcon]}>🗑</Text>
                </Pressable>
              </>
            )}
          </View>
        }
      />
      {isEditing ? (
        <PaymentMethodNameForm
          initialValue={method.name}
          onSubmit={(name) => onSubmitRename(method.id, name)}
          onCancel={onCancel}
          error={formError}
          isSaving={isSaving}
        />
      ) : null}
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    trailing: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.space.md,
      paddingHorizontal: theme.space.xs,
    },
    actionIcon: {
      color: theme.color.text.secondary,
      fontSize: 18,
    },
    deleteIcon: {
      color: theme.color.status.negative,
    },
    // PrimaryButton's own disabled opacity, the app's shared dim treatment.
    dimmed: {
      opacity: 0.5,
    },
  });
}

export default PaymentMethodRow;
