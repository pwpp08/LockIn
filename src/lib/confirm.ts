import { useSyncExternalStore } from 'react';

export type ConfirmRequest = {
  title: string;
  message: string;
  yesLabel: string;
  onYes(): void;
  /** The other button; "Mégse" when not given. */
  noLabel?: string;
  /** 'danger' (red, the default) for deleting; 'accent' (blue) for a plain yes. */
  tone?: 'danger' | 'accent';
};

let pending: ConfirmRequest | null = null;
const listeners = new Set<() => void>();

function set(next: ConfirmRequest | null) {
  pending = next;
  listeners.forEach((l) => l());
}

/** A yes/no dialog in the app's own style; `onYes` runs only after the user confirms. */
export function confirmAction(
  title: string,
  message: string,
  yesLabel: string,
  onYes: () => void,
  options?: Pick<ConfirmRequest, 'noLabel' | 'tone'>,
) {
  set({ title, message, yesLabel, onYes, ...options });
}

export function closeConfirm() {
  set(null);
}

/** The dialog waiting for an answer, for the one ConfirmHost at the root. */
export function usePendingConfirm(): ConfirmRequest | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => pending,
    () => pending,
  );
}
