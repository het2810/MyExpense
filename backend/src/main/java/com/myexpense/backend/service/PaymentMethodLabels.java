package com.myexpense.backend.service;

import java.util.Locale;
import java.util.Set;

/**
 * The two built-in payment-method labels — the backend's single constant
 * holder for them (ADR 0029 §1). The frontend mirror is
 * {@code utils/paymentMethods.js#BUILT_IN_PAYMENT_METHOD_LABELS}.
 *
 * <p>The built-ins are not rows and are never sent as labels in a response
 * (clients render them from their own constants). The backend needs them for
 * one rule only: a custom method may not be named after a built-in
 * (ADR 0029 §4.1 step 3, backed by {@code chk_payment_methods_name_not_reserved}).
 * "Online" and "Multiple" are deliberately not reserved.
 */
public final class PaymentMethodLabels {

    /** {@code payment_mode = 'cash'}. */
    public static final String CASH = "Cash";

    /** {@code payment_mode = 'online'} — renamed from "Online" by ADR 0029 ruling 1; the value is unchanged. */
    public static final String ACCOUNT = "Account";

    /** Lower-cased built-in labels a custom method name may not equal. */
    static final Set<String> RESERVED_LOWER_NAMES =
            Set.of(CASH.toLowerCase(Locale.ROOT), ACCOUNT.toLowerCase(Locale.ROOT));

    private PaymentMethodLabels() {
    }
}
