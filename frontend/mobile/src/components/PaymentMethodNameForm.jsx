import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../theme/useTheme';
import TextInput from './TextInput';
import TextButton from './TextButton';
import { PAYMENT_METHOD_NAME_MAX_LENGTH } from '../utils/paymentMethods';

/**
 * Inline name form for the Payment Methods screen — create ("NAME", "e.g.
 * Card") and rename (prefilled) — docs/ui/design-system.md §7.9.5, the
 * `CategoryEditForm` pattern: a `TextInput`, Save/Cancel `TextButton`s, the
 * error under the input. Holds only the draft text; validation and the write
 * belong to `usePaymentMethodsManager`.
 *
 * @param {{
 *   initialValue?: string,
 *   onSubmit: (name: string) => void,
 *   onCancel: () => void,
 *   error?: string | null,
 *   isSaving?: boolean,
 *   style?: object,
 * }} props
 */
function PaymentMethodNameForm({ initialValue = '', onSubmit, onCancel, error, isSaving = false, style }) {
  const theme = useTheme();
  const styles = createStyles(theme);
  const [name, setName] = useState(initialValue);

  return (
    <View style={[styles.block, style]}>
      <TextInput
        label="NAME"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Card"
        maxLength={PAYMENT_METHOD_NAME_MAX_LENGTH}
        autoCapitalize="words"
        error={error}
        autoFocus
      />
      <View style={styles.actions}>
        <TextButton label="Cancel" onPress={onCancel} inline />
        <TextButton
          label={isSaving ? 'Saving…' : 'Save'}
          onPress={isSaving ? undefined : () => onSubmit(name)}
          inline
        />
      </View>
    </View>
  );
}

function createStyles(theme) {
  return StyleSheet.create({
    block: {
      marginBottom: theme.space.sm,
      backgroundColor: theme.color.background.surfaceAlt,
      borderRadius: theme.radius.md,
      paddingHorizontal: theme.space.md,
      paddingTop: theme.space.sm,
    },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: theme.space.lg,
      paddingBottom: theme.space.sm,
    },
  });
}

export default PaymentMethodNameForm;
