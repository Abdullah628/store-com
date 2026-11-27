'use client';

import { useEffect, useRef, useState } from 'react';
import { getProfile } from '@/lib/account';
import { useUiT } from '@/lib/useLang';
import s from './LeadPopup.module.css';

/**
 * The lead-capture popup's look: a gift box that floats gently over a slowly
 * moving light, and — once the shopper has claimed the offer — the box
 * opens and the toys come out. Purely presentational: LeadCapturePopup owns
 * when it opens, the form submission and the coupon.
 *
 * This file is loaded lazily (next/dynamic, ssr:false) so neither its code,
 * its CSS nor its artwork touches the page until the popup actually opens.
 * The animations themselves are CSS-only — see LeadPopup.module.css.
 */

// Versioned file names: /popup/* is served with an immutable cache header
// (next.config.ts), so a changed image needs a new name.
const BOX_SRC = '/popup/gift-box-v1.webp';
const OPEN_SRC = '/popup/gift-box-open-v1.webp';

// The popup comes back on every page until the shopper signs up, so what
// they have typed so far is kept on their device and put back — they never
// have to retype it. Cleared once the form is submitted.
const DRAFT_KEY = 'bb_lead_draft_v1';
type Fields = { fullName: string; email: string; phone: string };

function initialFields(): Fields {
  let draft: Partial<Fields> = {};
  try {
    draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}') || {};
  } catch {
    /* private mode / corrupt value — start empty */
  }
  const profile = getProfile();
  return {
    fullName: draft.fullName || profile.fullName || '',
    email: draft.email || profile.email || '',
    phone: draft.phone || profile.phone || '',
  };
}

type Piece = {
  shape: 'ring' | 'dot' | 'dash';
  color: string;
  x: number;
  y: number;
  r: number;
  delay: number;
  size: number;
};

// A handful of pieces is enough — the burst is one-shot, not a particle
// system.
const CONFETTI: Piece[] = [
  { shape: 'ring', color: '#E8408C', x: -70, y: -34, r: 60, delay: 0.32, size: 11 },
  { shape: 'dot', color: '#FFC93C', x: 118, y: -46, r: 0, delay: 0.34, size: 8 },
  { shape: 'dash', color: '#1BB6A6', x: -132, y: 6, r: 70, delay: 0.36, size: 14 },
  { shape: 'ring', color: '#4FA3E0', x: 142, y: 14, r: -50, delay: 0.33, size: 10 },
  { shape: 'dot', color: '#E8408C', x: -24, y: 70, r: 0, delay: 0.38, size: 6 },
  { shape: 'dash', color: '#F4845F', x: 46, y: 88, r: -40, delay: 0.4, size: 13 },
  { shape: 'dot', color: '#7DBE6E', x: -108, y: 92, r: 0, delay: 0.35, size: 7 },
  { shape: 'ring', color: '#FFC93C', x: 96, y: 120, r: 80, delay: 0.42, size: 9 },
  { shape: 'dash', color: '#E8408C', x: -60, y: 150, r: 30, delay: 0.44, size: 12 },
  { shape: 'dot', color: '#4FA3E0', x: 20, y: 170, r: 0, delay: 0.37, size: 6 },
  { shape: 'ring', color: '#7DBE6E', x: -148, y: 60, r: -70, delay: 0.41, size: 10 },
  { shape: 'dot', color: '#F4845F', x: 150, y: 80, r: 0, delay: 0.39, size: 7 },
  { shape: 'dash', color: '#FFC93C', x: 6, y: -60, r: 20, delay: 0.3, size: 12 },
  { shape: 'ring', color: '#1BB6A6', x: 70, y: -10, r: 90, delay: 0.43, size: 8 },
];

// 16 thin wedges fanning out from the centre; the gradient in the <svg>
// below fades them out with distance.
const RAY_PATHS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * 22.5 * Math.PI) / 180;
  const half = (2.5 * Math.PI) / 180;
  const pt = (t: number) => `${(100 * Math.cos(t)).toFixed(1)} ${(100 * Math.sin(t)).toFixed(1)}`;
  return `M0 0L${pt(a - half)}L${pt(a + half)}Z`;
}).join('');

export interface LeadPopupViewProps {
  status: 'idle' | 'sending' | 'done' | 'error';
  message: string;
  couponCode: string;
  title: string;
  subtitle: string;
  /** Button and success-screen wording, already resolved to the
   *  campaign's text or the built-in default. `success` blank = default. */
  labels: { submit: string; success: string; successNote: string; continue: string };
  onSubmit: (values: { fullName: string; email: string; phone: string }) => void;
  onDismiss: () => void;
}

const inputCls =
  'h-11 w-full rounded-full border border-[#E9EDF3] bg-white px-4 text-sm text-ink-900 placeholder:text-[13px] placeholder:text-slate-400 focus:border-ink-400 focus:outline-none';

export default function LeadPopupView({
  status,
  message,
  couponCode,
  title,
  subtitle,
  labels,
  onSubmit,
  onDismiss,
}: LeadPopupViewProps) {
  const t = useUiT();
  // Lazy initialiser: this component only ever renders in the browser
  // (ssr:false), so localStorage is available.
  const [initial] = useState(initialFields);
  const [fullName, setFullName] = useState(initial.fullName);
  const [email, setEmail] = useState(initial.email);
  const [phone, setPhone] = useState(initial.phone);
  const dialogRef = useRef<HTMLDivElement>(null);
  const done = status === 'done';
  // Once the closed box has finished vanishing, remove it (and its
  // looping float animation) instead of leaving it animating invisibly.
  const [boxGone, setBoxGone] = useState(false);

  useEffect(() => {
    // Warm the "toys out of the box" artwork while the shopper is filling
    // in the form, so it is decoded and ready when the reveal starts.
    const img = new Image();
    img.decoding = 'async';
    img.src = OPEN_SRC;
    img.decode?.().catch(() => {});

    dialogRef.current?.focus({ preventScroll: true });
  }, []);

  // Keep the draft in step with what has been typed; drop it on success.
  useEffect(() => {
    try {
      if (done || !(fullName || email || phone)) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ fullName, email, phone }));
    } catch {
      /* ignore */
    }
  }, [fullName, email, phone, done]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSubmit({ fullName, email, phone });
  }

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lead-popup-title"
      className={`${s.overlay} fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden overscroll-contain bg-black/60 outline-none`}
    >
      <div className="flex min-h-full items-center justify-center p-4">
        <div className={s.wrap} data-state={done ? 'done' : 'idle'}>
          {/* Moving light — behind the card, so only what peeks out above and
              beside it shows. */}
          <div className={s.light} aria-hidden="true">
            <svg className={s.rays} viewBox="-100 -100 200 200">
              <defs>
                <radialGradient id="lead-popup-rays" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="100">
                  <stop offset="0.08" stopColor="#FFE082" stopOpacity="0.3" />
                  <stop offset="0.92" stopColor="#FFE082" stopOpacity="0" />
                </radialGradient>
              </defs>
              <path d={RAY_PATHS} fill="url(#lead-popup-rays)" />
            </svg>
            <span className={s.glow} />
          </div>

          <div className="relative z-10 rounded-[32px] bg-[#F3F3F4] px-6 pb-[26px] pt-[111px] shadow-[0_28px_70px_-14px_rgba(0,0,0,0.4)]">
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close"
              className="absolute right-0.5 top-0.5 z-30 flex h-10 w-10 items-center justify-center text-ink-900 transition hover:opacity-60"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </button>

            {/* A merchant-written headline can be a whole sentence; the big
                size is for the short built-in "10% OFF". */}
            <h2
              id="lead-popup-title"
              className={`text-balance break-words text-center font-extrabold tracking-tight text-ink-700 ${
                title.length > 22 ? 'text-[24px] leading-[30px]' : 'text-[32px] leading-[40px]'
              }`}
            >
              {title}
            </h2>
            <p className="mt-3 text-center text-sm font-medium text-black">{subtitle}</p>

            <div aria-live="polite">
              {done ? (
                <div className="text-center">
                  {couponCode ? (
                    <>
                      <p className={`${s.reveal} mt-7 text-base font-semibold text-slate-800`} style={{ '--d': '0.7s' } as React.CSSProperties}>
                        {labels.success || t('leadPopupCodeIntro')}
                      </p>
                      <div
                        className={`${s.reveal} mt-[22px] flex h-14 items-center justify-center rounded-2xl border-2 border-dashed border-[#3D9B7C] bg-white text-[22px] font-bold text-[#197A90]`}
                        style={{ '--d': '0.85s' } as React.CSSProperties}
                      >
                        {couponCode}
                      </div>
                      <p className={`${s.reveal} mt-3.5 text-sm text-slate-500`} style={{ '--d': '1s' } as React.CSSProperties}>
                        {labels.successNote}
                      </p>
                    </>
                  ) : (
                    <p className={`${s.reveal} mt-7 text-base font-semibold text-ink-900`} style={{ '--d': '0.7s' } as React.CSSProperties}>
                      {labels.success || t('leadPopupAllSet')}
                    </p>
                  )}
                  <button
                    type="button"
                    autoFocus
                    onClick={onDismiss}
                    className={`${s.reveal} mt-6 h-11 w-full rounded-full bg-[#111] text-sm font-semibold text-white transition hover:bg-ink-700`}
                    style={{ '--d': '1.15s' } as React.CSSProperties}
                  >
                    {labels.continue}
                  </button>
                </div>
              ) : (
                // Standard autocomplete tokens + name/id + a real <label> are
                // what let the browser's saved-info suggestions and the
                // Facebook / Instagram in-app browser's autofill recognise
                // these three fields and fill them in one tap.
                <form onSubmit={handleSubmit} method="post" autoComplete="on" className="mt-[26px] space-y-3">
                  <div>
                    <label htmlFor="lead-popup-name" className="sr-only">
                      {t('leadPopupNamePh')}
                    </label>
                    <input
                      id="lead-popup-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      autoCapitalize="words"
                      enterKeyHint="next"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('leadPopupNamePh')}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-popup-email" className="sr-only">
                      {t('leadPopupEmailPh')}
                    </label>
                    <input
                      id="lead-popup-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('leadPopupEmailPh')}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="lead-popup-phone" className="sr-only">
                      {t('leadPopupPhonePh')}
                    </label>
                    <input
                      id="lead-popup-phone"
                      name="tel"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      enterKeyHint="go"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('leadPopupPhonePh')}
                      className={inputCls}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={status === 'sending'}
                    className="h-11 w-full rounded-full bg-[#111] text-sm font-semibold text-white transition hover:bg-ink-700 disabled:opacity-60"
                  >
                    {status === 'sending' ? t('leadPopupSubmitting') : labels.submit}
                  </button>
                  {status === 'error' && (
                    <p role="alert" className="text-center text-xs text-rose-600">
                      {message}
                    </p>
                  )}
                </form>
              )}
            </div>
          </div>

          {/* Box and toys — in front of the card, overlapping its top edge. */}
          <div className={s.stage} aria-hidden="true">
            <div className={s.shadow} />

            {!boxGone && (
              <div
                className={s.closedWrap}
                data-out={done ? 'true' : undefined}
                onAnimationEnd={(e) => {
                  // Only the wrapper's own exit animation ends; the loops
                  // inside it never do.
                  if (done && e.target === e.currentTarget) setBoxGone(true);
                }}
              >
                <div className={s.bob}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className={s.boxImg} src={BOX_SRC} width={188} height={181} alt="" decoding="async" />
                </div>
              </div>
            )}

            {done && (
              <>
                <span className={s.flash} />
                <div className={s.openWrap}>
                  <div className={s.openFloat}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className={s.openImg} src={OPEN_SRC} width={324} height={287} alt="" decoding="async" />
                  </div>
                </div>
                {CONFETTI.map((p, i) => (
                  <span
                    key={i}
                    className={`${s.confetti} ${s[p.shape]}`}
                    style={
                      {
                        '--x': `${p.x}px`,
                        '--y': `${p.y}px`,
                        '--r': `${p.r}deg`,
                        '--d': `${p.delay}s`,
                        '--s': `${p.size}px`,
                        '--c': p.color,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
