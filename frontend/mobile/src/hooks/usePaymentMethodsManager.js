import { useCallback, useState } from 'react';
import { usePaymentMethods } from './usePaymentMethods';
import { useIsOnline } from './useSyncStatus';
import { validatePaymentMethodName } from '../utils/paymentMethods';

const FREE_LIMIT_UPSELL =
  'The free plan includes 1 custom payment method. Upgrade to Premium for unlimited methods.';
const UNLOCK_AVAILABLE_UPSELL =
  'The free plan includes 1 custom payment method. Tap a locked method to unlock it — the others stay locked until you upgrade to Premium.';
const UNLOCK_USED_UPSELL =
  "You've unlocked one payment method on the free plan. Upgrade to Premium to use the others.";
const UNLOCK_USED_NOTICE =
  "You've already unlocked a payment method on the free plan. Upgrade to Premium to use the others.";

/**
 * Everything the Payment Methods screen does —
 * docs/ui/design-system.md §7.9.5, docs/decisions/0029-custom-payment-methods.md
 * §4, §6.1, §7.1. The screen renders; this owns the one-form-at-a-time state,
 * the client-side name check, the delete confirmation and the upsell choice
 * (constitution §8).
 *
 * - **Online-only writes** (§6.1): offline, every write affordance is
 *   disabled and the screen says why; the list still renders from cache.
 * - **The upsell reads `canCreate`, never a local count** — the server owns
 *   the limit. Which upsell copy shows depends on whether any method is
 *   locked (a downgraded account, ruling 3/4) or not (a free account that used
 *   its 1 slot).
 * - Name rules are mirrored client-side for an immediate inline error only;
 *   the server re-checks (`409 PAYMENT_METHOD_NAME_ALREADY_EXISTS`).
 */
export function usePaymentMethodsManager() {
  const methods = usePaymentMethods();
  const isOnline = useIsOnline();

  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formError, setFormError] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleteError, setDeleteError] = useState(null);
  const [pendingUnlock, setPendingUnlock] = useState(null);

  const canWrite = isOnline && !methods.isSaving;
  const hasLockedMethods = methods.paymentMethods.some((method) => method.locked);
  let upsellMessage = null;
  if (methods.hasLoaded && !methods.canCreate) {
    if (methods.canUnlock) {
      upsellMessage = UNLOCK_AVAILABLE_UPSELL;
    } else {
      upsellMessage = hasLockedMethods ? UNLOCK_USED_UPSELL : FREE_LIMIT_UPSELL;
    }
  }

  const startCreate = useCallback(() => {
    setEditingId(null);
    setFormError(null);
    setIsCreating(true);
  }, []);

  const startRename = useCallback((id) => {
    setIsCreating(false);
    setFormError(null);
    setEditingId(id);
  }, []);

  const cancelForm = useCallback(() => {
    setIsCreating(false);
    setEditingId(null);
    setFormError(null);
  }, []);

  /**
   * @param {string} rawName
   */
  async function submitCreate(rawName) {
    const { name, error } = validatePaymentMethodName(rawName, methods.paymentMethods);
    if (error) {
      setFormError(error);
      return;
    }
    const result = await methods.createPaymentMethod(name);
    if (result.success) {
      cancelForm();
    } else if (result.error) {
      setFormError(result.error);
    }
  }

  /**
   * @param {string} id
   * @param {string} rawName
   */
  async function submitRename(id, rawName) {
    const current = methods.paymentMethods.find((method) => method.id === id);
    const { name, error } = validatePaymentMethodName(rawName, methods.paymentMethods, id);
    if (error) {
      setFormError(error);
      return;
    }
    if (current && current.name === name) {
      cancelForm();
      return;
    }
    const result = await methods.renamePaymentMethod(id, name);
    if (result.success) {
      cancelForm();
    } else if (result.error) {
      setFormError(result.error);
    }
  }

  function requestDelete(method) {
    setDeleteError(null);
    setPendingDelete(method);
  }

  function cancelDelete() {
    setPendingDelete(null);
  }

  async function confirmDelete() {
    const method = pendingDelete;
    setPendingDelete(null);
    if (!method) {
      return;
    }
    const result = await methods.deletePaymentMethod(method.id);
    if (!result.success && result.error) {
      setDeleteError(result.error);
    }
  }

  /**
   * ADR 0029 amendment 2 — tapping a locked row offers to unlock it (once per
   * free period, no switching), or explains why it can't.
   * @param {{ id: string, name: string, locked: boolean }} method
   */
  function pressMethod(method) {
    if (!method.locked || !canWrite) {
      return;
    }
    setDeleteError(null);
    if (methods.canUnlock) {
      setPendingUnlock(method);
    } else {
      setDeleteError(UNLOCK_USED_NOTICE);
    }
  }

  function cancelUnlock() {
    setPendingUnlock(null);
  }

  async function confirmUnlock() {
    const method = pendingUnlock;
    setPendingUnlock(null);
    if (!method) {
      return;
    }
    const result = await methods.unlockPaymentMethod(method.id);
    if (!result.success && result.error) {
      setDeleteError(result.error);
    }
  }

  return {
    paymentMethods: methods.paymentMethods,
    hasLoaded: methods.hasLoaded,
    isLoading: methods.isLoading,
    loadError: methods.hasLoaded ? null : methods.loadError,
    reload: methods.reload,
    isSaving: methods.isSaving,
    isOnline,
    canWrite,
    canCreate: methods.canCreate,
    upsellMessage,
    isCreating,
    editingId,
    formError,
    startCreate,
    startRename,
    cancelForm,
    submitCreate,
    submitRename,
    pendingDelete,
    deleteError,
    requestDelete,
    cancelDelete,
    confirmDelete,
    pressMethod,
    pendingUnlock,
    cancelUnlock,
    confirmUnlock,
  };
}
