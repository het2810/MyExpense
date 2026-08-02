package com.myexpense.backend.entity;

/**
 * Mirrors the {@code transactions.payment_mode} values exactly
 * (docs/architecture/data-model.md §2.2, ADR 0029 §1): {@code 'cash'} |
 * {@code 'online'} | {@code 'custom'} | {@code 'multiple'}. Persisted via
 * {@link PaymentModeConverter}, which also maps
 * {@code transaction_payment_allocations.payment_mode}.
 *
 * <p><strong>{@code payment_mode} is {@code NOT NULL} on every row regardless
 * of {@code user_settings.payment_mode_enabled}</strong> — that flag decides
 * whether Add Expense <em>shows</em> the payment-mode fields, never whether the
 * column is populated (docs/decisions/0019-subcategories-one-optional-level.md
 * §6.1 cites this exact precedent). Nothing in the Transactions write path
 * reads that setting.
 *
 * <ul>
 *   <li>{@link #CASH} — built-in "Cash".</li>
 *   <li>{@link #ONLINE} — built-in <strong>"Account"</strong>. Renamed from
 *       "Online" by ADR 0029 ruling 1; the stored value stays
 *       {@code 'online'}. Labels live in {@code PaymentMethodLabels}.</li>
 *   <li>{@link #CUSTOM} — one custom method; the row carries
 *       {@code payment_method_id}.</li>
 *   <li>{@link #MULTIPLE} — two or more methods, carried by the current
 *       revision of {@code transaction_payment_allocations}. Never the mode of
 *       an allocation row itself.</li>
 * </ul>
 *
 * <p><strong>{@code 'both'} was removed by ADR 0029 §2.5</strong> — V20 migrated
 * every such row to {@code multiple} or a single mode. Do not re-add it; a
 * request carrying it is {@code 400}.
 */
public enum PaymentMode {

    CASH("cash"),
    ONLINE("online"),
    CUSTOM("custom"),
    MULTIPLE("multiple");

    private final String value;

    PaymentMode(String value) {
        this.value = value;
    }

    public String getValue() {
        return value;
    }

    /** The exact lowercase contract/column value → enum. See {@link TransactionType#fromValue}. */
    public static PaymentMode fromValue(String value) {
        for (PaymentMode mode : values()) {
            if (mode.value.equals(value)) {
                return mode;
            }
        }
        throw new IllegalArgumentException("Unknown payment mode: " + value);
    }
}
