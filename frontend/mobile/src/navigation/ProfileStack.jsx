import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import ProfileScreen from '../screens/main/ProfileScreen';
import ActivitiesScreen from '../screens/main/ActivitiesScreen';
import BudgetSettingsScreen from '../screens/main/BudgetSettingsScreen';
import BudgetSummaryScreen from '../screens/main/BudgetSummaryScreen';
import NotificationsScreen from '../screens/main/NotificationsScreen';
import ManageCategoriesScreen from '../screens/main/ManageCategoriesScreen';
import PaymentMethodsScreen from '../screens/main/PaymentMethodsScreen';
import VerifyContactScreen from '../screens/main/VerifyContactScreen';
import TransactionHistoryScreen from '../screens/main/TransactionHistoryScreen';
import TransactionHistoryPeriodScreen from '../screens/main/TransactionHistoryPeriodScreen';

const Stack = createNativeStackNavigator();

/**
 * Profile tab stack — docs/architecture/frontend-navigation.md Section 2.
 * ProfileHome is the initial route.
 *
 * Activities is a real push route (docs/decisions/0008-activity-log-system.md
 * §5) — reached from ProfileScreen's "Activities" preferences row.
 *
 * BudgetSettings/BudgetSummary (docs/decisions/0010-budget-settings.md,
 * 0011-post-auth-budget-gate.md's second same-day amendment) — the same
 * two shared screen components the root-level mandatory gate renders
 * (RootNavigator.jsx), registered here a second time as normal,
 * back-navigable pushes (`isMandatory` omitted/false in this instance).
 * Reached from ProfileScreen's "Budget Settings" preferences row, which
 * routes to whichever of the two is appropriate depending on whether the
 * current activePeriod has already ended (ProfileScreen.jsx's
 * handlePreferencePress).
 *
 * Notifications (docs/decisions/0012-notifications-system.md) is now built
 * too — reached from this tab's header bell (NotificationBell.jsx,
 * ScreenHeader's rightSlot) — the same shared NotificationsScreen component
 * also registered in MyExpenseStack.jsx/SplitStack.jsx (one component,
 * three route registrations, per frontend-navigation.md §2.3's
 * long-standing plan). Profile's own former "Notifications" preferences row
 * is removed (profileMocks.js) — the header bell is the sole entry point.
 *
 * ManageCategories (new 2026-10-23, Project Owner request) — reached from
 * ProfileScreen's "Manage Categories" preferences row, which replaced the
 * former "Subcategories" switch. A plain back-navigable push, exactly like
 * Activities and BudgetSettings above and for the same reason: it is a
 * drill-down into data the account already has, not a creation flow, so it is
 * not a root-level modal. Needs a row in frontend-navigation.md §2.3 and in
 * its screen inventory — the System Architect owns that file.
 *
 * PaymentMethods (new 2026-11-22, docs/decisions/0029-custom-payment-methods.md
 * §7.1, frontend-navigation.md inventory #24) — reached from ProfileScreen's
 * "Payment Methods" row, shown only while the Payment Mode setting is on. No
 * params. A plain push for the same reason as ManageCategories.
 */
function ProfileStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="ProfileHome" component={ProfileScreen} />
      <Stack.Screen name="Activities" component={ActivitiesScreen} />
      <Stack.Screen name="BudgetSettings" component={BudgetSettingsScreen} />
      <Stack.Screen name="BudgetSummary" component={BudgetSummaryScreen} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen name="ManageCategories" component={ManageCategoriesScreen} />
      <Stack.Screen name="PaymentMethods" component={PaymentMethodsScreen} />
      {/* View, change and verify the email or phone number (ADR 0033 §2.9;
          phone required since 2026-11-29). `params.channel`: 'email' | 'phone'. */}
      <Stack.Screen name="VerifyContact" component={VerifyContactScreen} />
      {/* Transaction History (2026-11-30): period list, then one period's
          transactions. Plain pushes, like Activities. */}
      <Stack.Screen name="TransactionHistory" component={TransactionHistoryScreen} />
      <Stack.Screen name="TransactionHistoryPeriod" component={TransactionHistoryPeriodScreen} />
    </Stack.Navigator>
  );
}

export default ProfileStack;
