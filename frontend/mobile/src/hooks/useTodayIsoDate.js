import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { getTodayIsoDate } from '../utils/dateDisplay';

/**
 * Today's date (`YYYY-MM-DD`, device-local) as React state, so figures that
 * depend on "today" — e.g. the Dashboard's DAILY AVG denominator — recompute
 * when the calendar day rolls over.
 *
 * A tab screen stays mounted, so a plain `getTodayIsoDate()` read inside a
 * `useMemo` would keep yesterday's value until some other dependency changed.
 * This re-reads the date whenever the app returns to the foreground or the
 * screen regains focus. Setting the same string is a no-op for React (no
 * re-render), so dependents recompute only when the day actually changes.
 *
 * @returns {string} today's ISO date
 */
export function useTodayIsoDate() {
  const [todayIso, setTodayIso] = useState(getTodayIsoDate);

  const refresh = useCallback(() => {
    setTodayIso(getTodayIsoDate());
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        refresh();
      }
    });
    return () => subscription.remove();
  }, [refresh]);

  useFocusEffect(refresh);

  return todayIso;
}
