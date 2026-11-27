import { useEffect, useRef } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import { useTheme } from '../hooks/useTheme.js';
import {
  fetchMyAppearance,
  updateMyAppearance,
} from '../api/client.js';

// Persists the theme / appearance per company on the backend.
//   • On company switch — fetch the company's saved appearance and apply
//     it locally (so every user of the tenant sees the same look).
//   • On local appearance change — debounce + PUT it back so it sticks
//     across users / devices.
// Master / no-company sessions stay local-only (localStorage handles it).
export default function AppearanceCompanySync() {
  const { company } = useAuth();
  const theme = useTheme();
  // Skip the save effect on the tick right after hydrate so we don't echo
  // the server's payload straight back. Set true before calling hydrate,
  // consumed (and reset) by the next run of the save effect.
  const justHydrated = useRef(false);
  const lastCompanyId = useRef(null);
  const debounceTimer = useRef(null);

  // Hydrate on company change.
  useEffect(() => {
    const id = company?.id || null;
    if (id === lastCompanyId.current) return;
    lastCompanyId.current = id;
    if (!id) return;
    fetchMyAppearance()
      .then((appearance) => {
        if (appearance && Object.keys(appearance).length > 0) {
          justHydrated.current = true;
          theme.hydrate(appearance);
        }
      })
      .catch(() => {
        /* network / 403 — fall back to localStorage, non-fatal */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id]);

  // Debounced save on local appearance change.
  useEffect(() => {
    if (!company?.id) return;
    if (justHydrated.current) {
      // First state update after a hydrate — that's the server's payload
      // landing in the store, not a real user change. Skip the save.
      justHydrated.current = false;
      return;
    }
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => {
      updateMyAppearance({
        theme: theme.theme,
        presetId: theme.presetId,
        overrides: theme.overrides,
        componentDesigns: theme.componentDesigns,
        toastPosition: theme.toastPosition,
      }).catch(() => {
        /* user might not have permission — leave it in localStorage */
      });
    }, 600);
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, [
    company?.id,
    theme.theme,
    theme.presetId,
    theme.overrides,
    theme.componentDesigns,
    theme.toastPosition,
  ]);

  return null;
}
