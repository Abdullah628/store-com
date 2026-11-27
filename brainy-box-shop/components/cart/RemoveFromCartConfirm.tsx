'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import SmartImage from '@/components/shared/SmartImage';
import type { CartLine } from '@/lib/cart';
import { useUiT } from '@/lib/useLang';

/**
 * "Remove this item?" warning shown before a line leaves the cart — from
 * the trash button, or the − button when the quantity is already 1.
 * "Keep it" is the highlighted choice. Portalled to <body> so it sits
 * above the cart drawer, which is itself a modal.
 */
export default function RemoveFromCartConfirm({
  line,
  onCancel,
  onConfirm,
}: {
  line: CartLine;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useUiT();

  // Capture phase + stopPropagation: the cart drawer also closes on
  // Escape (lib/cart.tsx), and one press should only dismiss this dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t('removeConfirmKeep')}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-black/50"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="remove-confirm-title"
        aria-describedby="remove-confirm-body"
        className="relative z-10 w-full max-w-sm rounded-card bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center gap-3 rounded-2xl bg-ink-50 p-3">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-ink-100">
            {line.imageSrc ? (
              <SmartImage src={line.imageSrc} alt={line.imageAlt} fit="contain" sizes="56px" />
            ) : null}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink-900">{line.name}</p>
            {line.variantLabel && (
              <p className="truncate text-xs text-ink-500">{line.variantLabel}</p>
            )}
          </div>
        </div>

        <h2 id="remove-confirm-title" className="mt-4 text-lg font-bold text-ink-900">
          {t('removeConfirmTitle')}
        </h2>
        <p id="remove-confirm-body" className="mt-1 text-sm leading-relaxed text-ink-600">
          {t('removeConfirmBody')}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            className="h-11 rounded-full border border-rose-200 bg-white text-sm font-semibold text-rose-600 transition hover:bg-rose-50"
          >
            {t('removeConfirmYes')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            className="h-11 rounded-full bg-[#1B7B91] text-sm font-bold text-white transition hover:bg-[#166779]"
          >
            {t('removeConfirmKeep')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
