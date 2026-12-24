import { useSyncExternalStore } from 'react';

const preference = '(prefers-color-scheme: light)';

function subscribe(change: () => void) {
  const query = window.matchMedia?.(preference);
  query?.addEventListener('change', change);
  return () => query?.removeEventListener('change', change);
}

export function useLightAppearance() {
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(preference).matches ?? false, () => false);
}
