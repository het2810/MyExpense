import { create } from 'zustand';
import * as paymentMethodsApi from '../api/paymentMethodsApi';
import { isApiError } from '../api/apiError';
import { getErrorMessage, isSessionTerminalError } from '../api/errorMessages';
import { bindStorePersistence } from '../offline/persistence';
import { getIsOnline } from '../offline/connectivity';
import { getSessionEpoch, registerSignOutReset } from './signOutReset';
import { useTransactionsStore } from './useTransactionsStore';
import { useCategoryTransactionsStore } from './useCategoryTransactionsStore';
import {
  CACHE_CONTRACT_STATE,
  keepsSnapshotOnFailure,
  nowIso,
  shouldFetch,
} from './offlineStoreSupport';

/**
 * The caller's custom payment methods — `GET/POST /payment-methods`,
 * `PATCH/DELETE /payment-methods/{id}` (docs/api/api-overview.md §16,
 * docs/decisions/0029-custom-payment-methods.md §5.1, §7.1).
 *
 * Holds the `PaymentMethodListResponse` snapshot verbatim —
 * `{ paymentMethods, customMethodLimit, canCreate }` — with the API's own field
 * names. Built-ins (Cash, Account) are never in it; they are constants in
 * `utils/paymentMethods.js`.
 *
 * ---
 * **READS ARE CACHED; WRITES ARE ONLINE-ONLY** (ADR 0029 §6.1). The list is
 * registered with the offline cache (`paymentMethods`, pulled after
 * `categories`), so Add Expense can offer methods with no network. The three
 * writes call the API directly and refuse offline: the free limit (§3.2) and
 * the lock (§3.1) both depend on server-held premium state, and a queued
 * create that failed the limit at replay would block every expense using it.
 *
 * **`locked` and `canCreate` are the server's.** After every successful write
 * the list is re-read (`load({ force: true })`) rather than recomputed here, so
 * the client never re-implements the limit or the lock rule. `useProfileStore`
 * re-reads it after a premium toggle for the same reason (§7.2).
 *
 * **A confirmed rename patches held transaction rows** (§7.2): names are
 * resolved at read time server-side (§4.3), so every past expense on the
 * method now reads the new name, and the two transaction stores are told so
 * without a reload.
 */

const OFFLINE_MESSAGE = 'Connect to the internet to add, rename or delete payment methods.';

const INITIAL_STATE = {
  /** @type {Array<{ id: string, name: string, locked: boolean, createdAt: string, updatedAt: string }>} */
  paymentMethods: [],
  /** `1` for a free account, `null` for premium (unlimited). */
  customMethodLimit: null,
  /** Server-derived and advisory; `POST` re-checks under its own lock. */
  canCreate: false,
  // ADR 0029 amendment 2. Absent in snapshots cached before it: read as false.
  canUnlock: false,
  /** True once `paymentMethods` holds a server (or cached) answer. */
  hasLoaded: false,
  isLoading: false,
  /** User-facing copy for a failed read when there is nothing to show, or null. */
  loadError: null,
  /** One write at a time, so two taps cannot race each other. */
  isSaving: false,
  ...CACHE_CONTRACT_STATE,
};

/**
 * @param {unknown} method
 * @returns {boolean}
 */
function isPaymentMethodResponse(method) {
  return (
    Boolean(method) &&
    typeof method.id === 'string' &&
    typeof method.name === 'string' &&
    typeof method.locked === 'boolean'
  );
}

/**
 * Minimal shape check so a null/HTML/empty-200 response is never written into
 * state as if it were a list.
 *
 * @param {unknown} response
 * @returns {boolean}
 */
function isPaymentMethodListResponse(response) {
  return (
    Boolean(response) &&
    Array.isArray(response.paymentMethods) &&
    response.paymentMethods.every(isPaymentMethodResponse) &&
    typeof response.canCreate === 'boolean' &&
    (response.customMethodLimit === null || Number.isInteger(response.customMethodLimit))
  );
}

/**
 * @param {number} epochAtStart
 * @returns {boolean}
 */
function hasSessionChanged(epochAtStart) {
  return getSessionEpoch() !== epochAtStart;
}

/**
 * @param {unknown} error
 * @returns {string | null}
 */
function toUserMessage(error) {
  return isSessionTerminalError(error) ? null : getErrorMessage(error);
}

export const usePaymentMethodsStore = create((set, get) => ({
  ...INITIAL_STATE,

  /**
   * `GET /payment-methods`. Cache-first per the ADR 0027 §8.8 store contract:
   * fetches when nothing is held, when the held list came from disk, or on
   * `{ force: true }`. Offline with a snapshot, the snapshot stays and no
   * error is shown.
   *
   * @param {{ force?: boolean }} [options]
   * @returns {Promise<void>}
   */
  load: async ({ force = false } = {}) => {
    const state = get();
    if (state.isLoading || !shouldFetch(state, force)) {
      return;
    }
    const epochAtStart = getSessionEpoch();
    const fetchStartedAt = nowIso();
    set({ isLoading: true, loadError: null });

    try {
      const response = await paymentMethodsApi.listPaymentMethods();
      if (hasSessionChanged(epochAtStart)) {
        return;
      }
      if (!isPaymentMethodListResponse(response)) {
        throw new Error('The payment methods response did not match the contract.');
      }
      set({
        paymentMethods: response.paymentMethods,
        customMethodLimit: response.customMethodLimit,
        canCreate: response.canCreate,
        canUnlock: response.canUnlock === true,
        hasLoaded: true,
        isLoading: false,
        loadError: null,
        isFromCache: false,
        fetchStartedAt,
      });
    } catch (error) {
      if (hasSessionChanged(epochAtStart)) {
        return;
      }
      if (keepsSnapshotOnFailure(get(), error)) {
        set({ isLoading: false });
        return;
      }
      set({ isLoading: false, loadError: toUserMessage(error) });
    }
  },

  /**
   * `POST /payment-methods`. Online-only.
   *
   * @param {string} name Already trimmed by the caller.
   * @returns {Promise<{ success: boolean, error: string | null }>}
   */
  create: async (name) =>
    runWrite(set, get, async () => {
      const created = await paymentMethodsApi.createPaymentMethod(name);
      if (!isPaymentMethodResponse(created)) {
        throw new Error('The create-payment-method response did not match the contract.');
      }
      set((state) => ({ paymentMethods: [...state.paymentMethods, created] }));
    }),

  /**
   * `PATCH /payment-methods/{id}`. Online-only. On success the held
   * transaction rows are patched to the new name (ADR 0029 §7.2).
   *
   * @param {string} id
   * @param {string} name Already trimmed by the caller.
   * @returns {Promise<{ success: boolean, error: string | null }>}
   */
  rename: async (id, name) =>
    runWrite(set, get, async () => {
      const renamed = await paymentMethodsApi.renamePaymentMethod(id, name);
      if (!isPaymentMethodResponse(renamed)) {
        throw new Error('The rename-payment-method response did not match the contract.');
      }
      set((state) => ({
        paymentMethods: state.paymentMethods.map((method) => (method.id === id ? renamed : method)),
      }));
      useTransactionsStore.getState().applyPaymentMethodRename(id, renamed.name);
      useCategoryTransactionsStore.getState().applyPaymentMethodRename(id, renamed.name);
    }),

  /**
   * `DELETE /payment-methods/{id}`. Online-only. A `404` means the method is
   * already gone (deleted on another device), which is the outcome the user
   * asked for, so it counts as success.
   *
   * @param {string} id
   * @returns {Promise<{ success: boolean, error: string | null }>}
   */
  // The re-read in runWrite refreshes every row's `locked` and `canUnlock`.
  unlock: async (id) =>
    runWrite(set, get, async () => {
      const unlocked = await paymentMethodsApi.unlockPaymentMethod(id);
      if (!isPaymentMethodResponse(unlocked)) {
        throw new Error('The unlock-payment-method response did not match the contract.');
      }
    }),

  remove: async (id) =>
    runWrite(set, get, async () => {
      try {
        await paymentMethodsApi.deletePaymentMethod(id);
      } catch (error) {
        if (!(isApiError(error) && error.code === 'PAYMENT_METHOD_NOT_FOUND')) {
          throw error;
        }
      }
      set((state) => ({
        paymentMethods: state.paymentMethods.filter((method) => method.id !== id),
      }));
    }),

  /** Drops this account's list — see signOutReset.js. */
  resetPaymentMethods: () => set({ ...INITIAL_STATE }),

  /**
   * ADR 0027 §8.8.
   *
   * @param {{ paymentMethods: object[], customMethodLimit: number | null, canCreate: boolean }} data
   * @param {string | null} fetchStartedAt
   */
  hydrateFromCache: (data, fetchStartedAt) => {
    if (!isPaymentMethodListResponse(data)) {
      return;
    }
    set({
      paymentMethods: data.paymentMethods,
      customMethodLimit: data.customMethodLimit,
      canCreate: data.canCreate,
      canUnlock: data.canUnlock === true,
      hasLoaded: true,
      isFromCache: true,
      fetchStartedAt,
      loadError: null,
    });
  },
}));

/**
 * The shared shape of the three online-only writes: refuse offline, one write
 * at a time, map failures to copy, then re-read the list so `locked` and
 * `canCreate` are the server's again.
 *
 * @param {Function} set
 * @param {Function} get
 * @param {() => Promise<void>} write Throws on failure.
 * @returns {Promise<{ success: boolean, error: string | null }>}
 */
async function runWrite(set, get, write) {
  if (get().isSaving) {
    return { success: false, error: null };
  }
  if (!getIsOnline()) {
    return { success: false, error: OFFLINE_MESSAGE };
  }
  const epochAtStart = getSessionEpoch();
  set({ isSaving: true });
  try {
    await write();
    if (hasSessionChanged(epochAtStart)) {
      return { success: false, error: null };
    }
    set({ isSaving: false });
  } catch (error) {
    if (hasSessionChanged(epochAtStart)) {
      return { success: false, error: null };
    }
    set({ isSaving: false });
    return { success: false, error: toUserMessage(error) };
  }
  // Awaited so the screen sees the server's fresh `canCreate`/`locked` when
  // this resolves. Its outcome does not change the result: the write is
  // confirmed either way, and a failed re-read leaves the confirmed list.
  await get().load({ force: true });
  return { success: true, error: null };
}

registerSignOutReset(() => {
  usePaymentMethodsStore.getState().resetPaymentMethods();
});

bindStorePersistence(usePaymentMethodsStore, {
  storeKey: 'paymentMethods',
  watch: (state) => [state.paymentMethods, state.customMethodLimit, state.canCreate, state.canUnlock],
  select: (state) => ({
    paymentMethods: state.paymentMethods,
    customMethodLimit: state.customMethodLimit,
    canCreate: state.canCreate,
    canUnlock: state.canUnlock,
  }),
  pull: () => usePaymentMethodsStore.getState().load({ force: true }),
  // ADR 0029 §6.3: after `categories` (3), before `budget` (4).
  pullOrder: 3.5,
});
