import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/useTheme';
import { getTabBarTopEdge } from '../../theme/layout';
import { usePaymentMethodsManager } from '../../hooks/usePaymentMethodsManager';
import { BUILT_IN_PAYMENT_METHOD_LABELS } from '../../utils/paymentMethods';
import ScreenHeader from '../../components/ScreenHeader';
import Card from '../../components/Card';
import ListItem from '../../components/ListItem';
import PrimaryButton from '../../components/PrimaryButton';
import InlineMessage from '../../components/InlineMessage';
import FormMessage from '../../components/FormMessage';
import ConfirmationDialog from '../../components/ConfirmationDialog';
import PaymentMethodRow from '../../components/PaymentMethodRow';
import PaymentMethodNameForm from '../../components/PaymentMethodNameForm';

/**
 * Payment Methods — docs/ui/design-system.md §7.9.5,
 * docs/decisions/0029-custom-payment-methods.md §7.1/§7.5. Registered as
 * `PaymentMethods` in ProfileStack.jsx (frontend-navigation.md), reached from
 * Profile's "Payment Methods" row, which shows only while the Payment Mode
 * setting is on. A plain push, like Manage Categories: a drill-down into data
 * the account already has.
 *
 * - BUILT-IN: Cash and Account, "Always available", no actions — they are
 *   constants, not resources (ADR 0029 §1).
 * - YOUR METHODS: one row per live custom method, LOCKED chip when locked,
 *   rename (inline form) and delete (ConfirmationDialog).
 * - Below the list: "Add payment method" while `canCreate`, otherwise the
 *   upsell card whose copy depends on whether methods are locked.
 * - Offline: every write affordance disabled with the §6.1 caption; the list
 *   renders from cache.
 *
 * All behaviour lives in `usePaymentMethodsManager`; screens never import
 * `src/api/*` (ADR 0016 §1). Errors are the mapped copy (errorMessages.js),
 * never raw server text (constitution §22).
 */
function PaymentMethodsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const styles = createStyles(theme, insets);
  const manager = usePaymentMethodsManager();
  const pendingName = manager.pendingDelete?.name ?? '';

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Payment Methods" onBack={() => navigation.goBack()} />

      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionLabel}>BUILT-IN</Text>
        <Card style={styles.card}>
          {[BUILT_IN_PAYMENT_METHOD_LABELS.cash, BUILT_IN_PAYMENT_METHOD_LABELS.online].map(
            (label) => (
              <ListItem key={label} title={label} subtitle="Always available" />
            ),
          )}
        </Card>

        <Text style={styles.sectionLabel}>YOUR METHODS</Text>
        <Card style={styles.card}>
          {!manager.hasLoaded && manager.isLoading ? (
            <Text style={styles.statusText}>Loading payment methods…</Text>
          ) : null}
          <InlineMessage message={manager.loadError} onRetry={manager.reload} />
          {manager.hasLoaded && manager.paymentMethods.length === 0 ? (
            <Text style={styles.statusText}>No custom methods yet.</Text>
          ) : null}
          <FormMessage message={manager.deleteError} style={styles.listMessage} />
          {manager.paymentMethods.map((method) => (
            <PaymentMethodRow
              key={method.id}
              method={method}
              isEditing={manager.editingId === method.id}
              canWrite={manager.canWrite}
              formError={manager.formError}
              isSaving={manager.isSaving}
              onStartRename={manager.startRename}
              onSubmitRename={manager.submitRename}
              onCancel={manager.cancelForm}
              onDelete={manager.requestDelete}
              onPress={manager.pressMethod}
            />
          ))}
        </Card>

        {manager.isOnline ? null : (
          <Text style={styles.offlineText}>
            Connect to the internet to add, rename or delete payment methods.
          </Text>
        )}

        {manager.isCreating ? (
          <PaymentMethodNameForm
            onSubmit={manager.submitCreate}
            onCancel={manager.cancelForm}
            error={manager.formError}
            isSaving={manager.isSaving}
          />
        ) : null}

        {manager.hasLoaded && manager.canCreate && !manager.isCreating ? (
          <PrimaryButton
            label="Add payment method"
            onPress={manager.startCreate}
            disabled={!manager.canWrite}
          />
        ) : null}

        {manager.upsellMessage ? (
          <Card style={styles.upsellCard}>
            <Text style={styles.upsellText}>{manager.upsellMessage}</Text>
          </Card>
        ) : null}
      </ScrollView>

      <ConfirmationDialog
        visible={manager.pendingDelete !== null}
        title={`Delete ${pendingName}?`}
        message={`Past expenses will still show ${pendingName}. You won't be able to choose it for new expenses.`}
        confirmLabel="Delete"
        destructive
        onConfirm={manager.confirmDelete}
        onCancel={manager.cancelDelete}
      />

      <ConfirmationDialog
        visible={manager.pendingUnlock !== null}
        title={`Unlock ${manager.pendingUnlock?.name ?? ''}?`}
        message="Are you sure you want to unlock this payment method? On the free plan you can unlock only one, and you can't switch later. Your other methods stay locked and come back when you upgrade to Premium."
        confirmLabel="Unlock"
        onConfirm={manager.confirmUnlock}
        onCancel={manager.cancelUnlock}
      />
    </View>
  );
}

function createStyles(theme, insets) {
  return StyleSheet.create({
    flex: {
      flex: 1,
      backgroundColor: theme.color.background.base,
    },
    container: {
      flexGrow: 1,
      paddingHorizontal: theme.space.xl,
      paddingTop: theme.space.md,
      // Behind the floating tab bar, no FAB — the same helper Manage
      // Categories uses.
      paddingBottom: getTabBarTopEdge(theme, insets) + theme.space.lg,
    },
    sectionLabel: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.label.fontSize,
      lineHeight: theme.type.label.lineHeight,
      fontWeight: theme.type.label.fontWeight,
      textTransform: theme.type.label.textTransform,
      letterSpacing: theme.type.label.letterSpacing,
      marginBottom: theme.space.sm,
    },
    card: {
      marginBottom: theme.space.xl,
    },
    statusText: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.body.fontSize,
      marginBottom: theme.space.sm,
    },
    listMessage: {
      marginBottom: theme.space.sm,
    },
    offlineText: {
      color: theme.color.text.tertiary,
      fontSize: theme.type.caption.fontSize,
      lineHeight: theme.type.caption.lineHeight,
      marginBottom: theme.space.md,
    },
    upsellCard: {
      marginTop: theme.space.md,
      backgroundColor: theme.color.background.surfaceAlt,
    },
    upsellText: {
      color: theme.color.text.secondary,
      fontSize: theme.type.body.fontSize,
      lineHeight: theme.type.body.lineHeight,
    },
  });
}

export default PaymentMethodsScreen;
