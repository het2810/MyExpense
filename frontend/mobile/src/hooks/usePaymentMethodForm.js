import { useMemo, useState } from 'react';
import { usePaymentMethods } from './usePaymentMethods';
import { toPaise } from '../utils/currency';
import {
  BUILT_IN_PAYMENT_METHOD_LABELS,
  MULTIPLE_PAYMENT_LABEL,
  UNKNOWN_CUSTOM_METHOD_LABEL,
  getReferencedMethodIds,
  sumPaise,
  toMethodKey,
} from '../utils/paymentMethods';

/**
 * Add Expense's PAYMENT MODE field — state, options and validation —
 * docs/decisions/0029-custom-payment-methods.md §7.4, docs/ui/design-system.md
 * §7.9.2/§7.9.3. The screen renders `PaymentMethodPicker` and
 * `PaymentAllocationFields` from what this returns and asks `validate` on Save.
 *
 * **Option availability mirrors the server's "newly selected" rule (§5.4).**
 * A method can be newly chosen only when live and unlocked. On an edit, the
 * methods the stored expense already references (`getReferencedMethodIds`, the
 * ADR's `S`) stay selectable even when now locked or deleted — shown greyed
 * with a LOCKED/DELETED chip — exactly as the server accepts them.
 *
 * **Setting off** (ADR 0029 §7.4): a create sends `paymentMode: 'cash'`; an
 * edit sends no payment field at all, so a custom/multiple row is never reset
 * to cash. The one thing that cannot be saved then is an amount change on a
 * `multiple` row (its stored allocations would no longer sum — a `400`), so
 * `validate` refuses it with copy that names the fix.
 *
 * @param {{ editingTransaction: object | null, paymentModeEnabled: boolean,
 *   amountText: string, currencySymbol: string }} input
 */
export function usePaymentMethodForm({ editingTransaction, paymentModeEnabled, amountText, currencySymbol }) {
  const { paymentMethods, hasLoaded } = usePaymentMethods({ enabled: paymentModeEnabled });

  const [selectedKey, setSelectedKey] = useState(() => getInitialKey(editingTransaction));
  const [allocations, setAllocations] = useState(() => getInitialAllocations(editingTransaction));
  const [lockedMessage, setLockedMessage] = useState(null);
  const [errors, setErrors] = useState({ picker: null, allocations: null, rows: {} });

  // Every method the form can name, in picker order: Cash, Account, available
  // custom (list order), retained locked custom, then retained-but-deleted.
  // A locked method is NOT offered (Project Owner ruling 2026-11-23) unless
  // the expense being edited already uses it — then it stays, greyed.
  const methods = useMemo(() => {
    const retainedIds = new Set(getReferencedMethodIds(editingTransaction));
    const retainedNames = getRetainedNames(editingTransaction);
    const toCustom = (id, label, availability, badgeStatus) => ({
      key: toMethodKey('custom', id),
      paymentMode: 'custom',
      paymentMethodId: id,
      label,
      availability,
      badgeStatus,
    });
    const listedIds = new Set(paymentMethods.map((method) => method.id));
    return [
      builtIn('cash'),
      builtIn('online'),
      ...paymentMethods
        .filter((method) => !method.locked)
        .map((method) => toCustom(method.id, method.name, 'available', null)),
      ...paymentMethods
        .filter((method) => method.locked && retainedIds.has(method.id))
        .map((method) => toCustom(method.id, method.name, 'retained', 'locked')),
      ...[...retainedIds]
        .filter((id) => !listedIds.has(id))
        .map((id) =>
          // Before the list has loaded, absence proves nothing: no badge.
          toCustom(id, retainedNames[id] ?? UNKNOWN_CUSTOM_METHOD_LABEL, 'retained', hasLoaded ? 'deleted' : null),
        ),
    ];
  }, [paymentMethods, hasLoaded, editingTransaction]);

  const pickerOptions = useMemo(
    () => [...methods, { key: 'multiple', paymentMode: 'multiple', label: MULTIPLE_PAYMENT_LABEL, availability: 'available', badgeStatus: null }],
    [methods],
  );
  const allocationMethods = useMemo(
    () => methods.filter((method) => method.availability !== 'locked'),
    [methods],
  );

  const isMultiple = selectedKey === 'multiple';
  const checkedMethods = allocationMethods.filter((method) => allocations[method.key]?.checked);
  const totalPaise = parseTotalPaise(amountText);
  const allocatedPaise = sumPaise(checkedMethods.map((method) => allocations[method.key].amountText || 0));

  const retainedCaptions = (isMultiple ? checkedMethods : pickerOptions.filter((o) => o.key === selectedKey))
    .filter((method) => method.availability === 'retained')
    .map((method) => `${method.label} is no longer available for new expenses. You can keep it on this one.`);

  function clearErrors() {
    setErrors((previous) =>
      previous.picker || previous.allocations || Object.keys(previous.rows).length > 0
        ? { picker: null, allocations: null, rows: {} }
        : previous,
    );
  }

  function selectOption(key) {
    const option = pickerOptions.find((candidate) => candidate.key === key);
    if (!option) {
      return;
    }
    if (option.availability === 'locked') {
      setLockedMessage(`${option.label} is locked on the free plan. Upgrade to Premium in Profile to use it.`);
      return;
    }
    setLockedMessage(null);
    setSelectedKey(key);
    clearErrors();
  }

  function toggleAllocation(key) {
    setAllocations((previous) => ({
      ...previous,
      [key]: { amountText: previous[key]?.amountText ?? '', checked: !previous[key]?.checked },
    }));
    clearErrors();
  }

  function changeAllocationAmount(key, text) {
    setAllocations((previous) => ({ ...previous, [key]: { checked: true, amountText: text } }));
    clearErrors();
  }

  /**
   * @param {{ parsedAmount: number, isAmountValid: boolean }} input
   * @returns {{ isValid: boolean, values: object, amountError?: string }} `values`
   *   are the payment keys of the intended-values object, in API field names
   *   (plus display-only names for the offline overlay and the activity log).
   */
  function validate({ parsedAmount, isAmountValid }) {
    if (!paymentModeEnabled) {
      if (!editingTransaction) {
        return { isValid: true, values: { paymentMode: 'cash' } };
      }
      const amountChanged = toPaise(parsedAmount) !== toPaise(Number(editingTransaction.amount));
      if (editingTransaction.paymentMode === 'multiple' && isAmountValid && amountChanged) {
        return {
          isValid: false,
          values: {},
          amountError:
            'This expense is split across payment methods. Turn on Payment Mode in Profile to change its amount.',
        };
      }
      return { isValid: true, values: {} };
    }

    const option = pickerOptions.find((candidate) => candidate.key === selectedKey);
    if (!option || option.availability === 'locked') {
      setErrors({
        picker: option
          ? 'This payment method is locked. Choose another one or upgrade to Premium.'
          : 'This payment method no longer exists. Choose another one.',
        allocations: null,
        rows: {},
      });
      return { isValid: false, values: {} };
    }

    if (!isMultiple) {
      const isCustom = option.paymentMode === 'custom';
      return {
        isValid: true,
        values: {
          paymentMode: option.paymentMode,
          paymentMethodId: isCustom ? option.paymentMethodId : null,
          paymentMethodName: isCustom ? option.label : null,
          paymentAllocations: [],
        },
      };
    }

    const nextErrors = { picker: null, allocations: null, rows: {} };
    if (isAmountValid) {
      if (checkedMethods.length < 2) {
        nextErrors.allocations = 'Choose at least two payment methods.';
      }
      checkedMethods.forEach((method) => {
        const text = allocations[method.key].amountText;
        const value = parseFloat(text);
        if (!text || Number.isNaN(value) || toPaise(value) <= 0) {
          nextErrors.rows[method.key] = `Enter an amount for ${method.label}.`;
        }
      });
      const hasRowErrors = Object.keys(nextErrors.rows).length > 0;
      if (!nextErrors.allocations && !hasRowErrors && allocatedPaise !== toPaise(parsedAmount)) {
        nextErrors.allocations = `Amounts must add up to ${currencySymbol}${formatMoney(toPaise(parsedAmount))}.`;
      }
    }
    setErrors(nextErrors);
    const isValid = !nextErrors.allocations && Object.keys(nextErrors.rows).length === 0;
    return {
      isValid,
      values: {
        paymentMode: 'multiple',
        paymentMethodId: null,
        paymentMethodName: null,
        paymentAllocations: checkedMethods.map((method) => ({
          paymentMode: method.paymentMode,
          paymentMethodId: method.paymentMethodId,
          paymentMethodName: method.paymentMode === 'custom' ? method.label : null,
          amount: toPaise(parseFloat(allocations[method.key].amountText)) / 100,
        })),
      },
    };
  }

  return {
    isVisible: paymentModeEnabled,
    pickerOptions,
    selectedKey,
    selectOption,
    pickerMessage: errors.picker || lockedMessage,
    // The locked-chip upsell is information, not an error.
    pickerMessageTone: errors.picker ? 'negative' : 'neutral',
    retainedCaptions,
    isMultiple,
    allocationRows: allocationMethods.map((method) => ({
      ...method,
      checked: Boolean(allocations[method.key]?.checked),
      amountText: allocations[method.key]?.amountText ?? '',
      error: errors.rows[method.key] ?? null,
    })),
    toggleAllocation,
    changeAllocationAmount,
    allocationSummary: totalPaise === null ? null : summarize(allocatedPaise, totalPaise, currencySymbol),
    allocationError: errors.allocations,
    clearErrors,
    validate,
  };
}

function builtIn(paymentMode) {
  return {
    key: paymentMode,
    paymentMode,
    paymentMethodId: null,
    label: BUILT_IN_PAYMENT_METHOD_LABELS[paymentMode],
    availability: 'available',
    badgeStatus: null,
  };
}

function getInitialKey(transaction) {
  switch (transaction?.paymentMode) {
    case 'online':
      return 'online';
    case 'custom':
      return transaction.paymentMethodId ? toMethodKey('custom', transaction.paymentMethodId) : 'cash';
    case 'multiple':
      return 'multiple';
    default:
      return 'cash';
  }
}

function getInitialAllocations(transaction) {
  if (transaction?.paymentMode !== 'multiple') {
    return {};
  }
  return Object.fromEntries(
    (transaction.paymentAllocations ?? []).map((allocation) => [
      toMethodKey(allocation.paymentMode, allocation.paymentMethodId),
      { checked: true, amountText: String(allocation.amount) },
    ]),
  );
}

/** Names of the stored expense's own custom methods, as its row carries them. */
function getRetainedNames(transaction) {
  const names = {};
  if (transaction?.paymentMode === 'custom' && transaction.paymentMethodId) {
    names[transaction.paymentMethodId] = transaction.paymentMethodName;
  }
  (transaction?.paymentAllocations ?? []).forEach((allocation) => {
    if (allocation.paymentMethodId) {
      names[allocation.paymentMethodId] = allocation.paymentMethodName;
    }
  });
  return names;
}

function parseTotalPaise(amountText) {
  const value = parseFloat(amountText);
  return amountText !== '' && !Number.isNaN(value) && value > 0 ? toPaise(value) : null;
}

function formatMoney(paise) {
  return (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** §7.9.3's summary line: "₹{allocated} of ₹{total} allocated", then Balanced / left / over. */
function summarize(allocatedPaise, totalPaise, currencySymbol) {
  const diffPaise = Math.abs(totalPaise - allocatedPaise);
  let state = 'balanced';
  if (allocatedPaise < totalPaise) {
    state = 'left';
  } else if (allocatedPaise > totalPaise) {
    state = 'over';
  }
  return {
    text: `${currencySymbol}${formatMoney(allocatedPaise)} of ${currencySymbol}${formatMoney(totalPaise)} allocated`,
    state,
    stateText:
      state === 'balanced'
        ? 'Balanced'
        : `${currencySymbol}${formatMoney(diffPaise)} ${state === 'left' ? 'left' : 'over'}`,
  };
}
