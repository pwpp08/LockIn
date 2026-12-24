import { useSyncExternalStore } from 'react';

export type Undo = { label: string; run(): void };

/** How long a delete can be taken back. */
const UNDO_MS = 6000;

let pending: Undo | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Undo | null) {
  if (timer) clearTimeout(timer);
  timer = next ? setTimeout(() => set(null), UNDO_MS) : null;
  pending = next;
  listeners.forEach((l) => l());
}

/** Shows "label · Visszavonás" for a moment; a newer offer replaces the older one. */
export function offerUndo(label: string, run: () => void) {
  set({ label, run });
}

export function takeUndo() {
  const offer = pending;
  set(null);
  offer?.run();
}

export function useUndo(): Undo | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
    () => pending,
  );
}
