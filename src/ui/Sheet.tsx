/** Bottom sheet built on <dialog>: focus stays inside, Escape and a tap outside close it. */
import { useEffect, useId, useRef, type ReactNode } from 'react';

interface SheetProps {
  title: string;
  onClose: () => void;
  /** false while saving: Escape and taps outside do nothing. */
  isDismissible?: boolean;
  children: ReactNode;
}

export function Sheet({ title, onClose, isDismissible = true, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // No close() on cleanup: removing the element ends the modal, and a queued
    // close event would shut the sheet again under React's double-run in development.
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        if (!isDismissible) e.preventDefault();
      }}
      // Close only on a tap that starts and ends on the backdrop, so a drag out of a field never loses the form.
      onPointerDown={(e) => {
        pressedOutside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (isDismissible && pressedOutside.current && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-line" aria-hidden="true" />
        <h2 id={titleId} className="font-display text-3xl font-semibold leading-tight">
          {title}
        </h2>
        <div className="mt-4">{children}</div>
      </div>
    </dialog>
  );
}
