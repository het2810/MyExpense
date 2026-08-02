import { useCallback, useEffect, useMemo } from 'react';
import { usePaymentMethodsStore } from '../store/usePaymentMethodsStore';

/**
 * The caller's custom payment methods, for screens —
 * docs/decisions/0029-custom-payment-methods.md §7.1.
 *
 * **This hook is the load trigger** (the `useCurrentUserProfile` pattern): a
 * screen that needs the list uses it and the cache-first read happens; mounting
 * several consumers costs one request per session. Pass `{ enabled: false }`
 * to read without triggering (e.g. while the Payment Mode setting is off).
 *
 * `usableCustomMethods` is the live, unlocked subset — what can be **newly**
 * chosen on an expense (ruling 5). `knownPaymentMethods` is the list for
 * `getMethodStatus`, or `null` while it has never loaded, so nothing is called
 * "deleted" on a guess.
 *
 * Screens never import `src/api/*` (ADR 0016 §1); writes go through the store.
 *
 * @param {{ enabled?: boolean }} [options]
 * @returns {{
 *   paymentMethods: object[],
 *   knownPaymentMethods: object[] | null,
 *   usableCustomMethods: object[],
 *   customMethodLimit: number | null,
 *   canCreate: boolean,
 *   hasLoaded: boolean,
 *   isLoading: boolean,
 *   loadError: string | null,
 *   isSaving: boolean,
 *   createPaymentMethod: (name: string) => Promise<{ success: boolean, error: string | null }>,
 *   renamePaymentMethod: (id: string, name: string) => Promise<{ success: boolean, error: string | null }>,
 *   deletePaymentMethod: (id: string) => Promise<{ success: boolean, error: string | null }>,
 *   reload: () => void,
 * }}
 */
export function usePaymentMethods({ enabled = true } = {}) {
  const paymentMethods = usePaymentMethodsStore((state) => state.paymentMethods);
  const customMethodLimit = usePaymentMethodsStore((state) => state.customMethodLimit);
  const canCreate = usePaymentMethodsStore((state) => state.canCreate);
  const canUnlock = usePaymentMethodsStore((state) => state.canUnlock);
  const hasLoaded = usePaymentMethodsStore((state) => state.hasLoaded);
  const isLoading = usePaymentMethodsStore((state) => state.isLoading);
  const loadError = usePaymentMethodsStore((state) => state.loadError);
  const isSaving = usePaymentMethodsStore((state) => state.isSaving);
  const load = usePaymentMethodsStore((state) => state.load);
  const createPaymentMethod = usePaymentMethodsStore((state) => state.create);
  const renamePaymentMethod = usePaymentMethodsStore((state) => state.rename);
  const deletePaymentMethod = usePaymentMethodsStore((state) => state.remove);
  const unlockPaymentMethod = usePaymentMethodsStore((state) => state.unlock);

  useEffect(() => {
    if (enabled) {
      load();
    }
  }, [enabled, load]);

  const reload = useCallback(() => {
    load({ force: true });
  }, [load]);

  const usableCustomMethods = useMemo(
    () => paymentMethods.filter((method) => !method.locked),
    [paymentMethods],
  );

  return {
    paymentMethods,
    knownPaymentMethods: hasLoaded ? paymentMethods : null,
    usableCustomMethods,
    customMethodLimit,
    canCreate,
    canUnlock,
    hasLoaded,
    isLoading,
    loadError,
    isSaving,
    createPaymentMethod,
    renamePaymentMethod,
    deletePaymentMethod,
    unlockPaymentMethod,
    reload,
  };
}
