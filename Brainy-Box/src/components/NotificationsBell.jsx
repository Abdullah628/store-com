import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  ShoppingBag,
  PackageCheck,
  Inbox,
  RefreshCw,
  Star,
  Ban,
} from 'lucide-react';
import clsx from 'clsx';
import { fetchNotifications, resolveAssetUrl } from '../api/client.js';
import Spinner from './Spinner.jsx';
import { SEGMENT_TONE, TAG_TONE } from './CustomerChip.jsx';
import { useBrowserNotifications } from '../hooks/useBrowserNotifications.jsx';
import { useAuth } from '../hooks/useAuth.jsx';

const POLL_MS = 60_000; // 1 minute
const SEEN_KEY = 'brainybox-notifications-seen-at';
// Separate from SEEN_KEY: tracks the most recent item we've fired a
// system notification for, so reopening the dropdown (which advances
// SEEN_KEY) doesn't suppress alerts for the next poll's *real* new
// items. Updated every poll regardless of dropdown state.
const NOTIFIED_KEY = 'brainybox-notifications-last-notified-at';

const fmt = (n) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n ?? 0);

function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!t) return '';
  const diff = Date.now() - t;
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

export default function NotificationsBell() {
  const navigate = useNavigate();
  const browserNotify = useBrowserNotifications();
  const { company } = useAuth();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [seenAt, setSeenAt] = useState(
    () => Number(localStorage.getItem(SEEN_KEY)) || 0,
  );
  const wrapRef = useRef(null);
  // Ref so we can read the last-notified watermark synchronously inside
  // the poll handler without re-binding the interval on every change.
  const lastNotifiedAtRef = useRef(
    Number(localStorage.getItem(NOTIFIED_KEY)) || 0,
  );

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await fetchNotifications();
      setData(d);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  };

  // Initial load + polling.
  useEffect(() => {
    load();
    const id = setInterval(load, POLL_MS);
    return () => clearInterval(id);
  }, []);

  // System notifications. Whenever the polled list contains items newer
  // than our last-notified watermark, fire a browser/PWA notification
  // for each (capped at 3 to avoid spam) and advance the watermark.
  // Only runs if the user explicitly enabled notifications in the
  // More-sheet toggle and granted the OS permission.
  useEffect(() => {
    if (!browserNotify.enabled) return;
    const items = data?.items || [];
    if (items.length === 0) return;
    const watermark = lastNotifiedAtRef.current;
    // Items are ordered newest-first by the API; we want the *new* ones
    // (date > watermark), still newest-first.
    const fresh = items.filter(
      (it) => new Date(it.date).getTime() > watermark,
    );
    if (fresh.length === 0) return;
    // First poll after enabling — establish the watermark without
    // firing a backlog of notifications.
    if (watermark === 0) {
      const top = new Date(items[0].date).getTime();
      lastNotifiedAtRef.current = top;
      localStorage.setItem(NOTIFIED_KEY, String(top));
      return;
    }
    // Brand each notification with the currently-active company so a
    // master / multi-tenant user sees which tenant the alert is from.
    // The favicon URL is resolved to absolute so the SW (running from
    // its own origin) can actually load the icon.
    const brand = company?.name || 'Storix';
    const iconRaw = company?.faviconUrl
      ? resolveAssetUrl(company.faviconUrl)
      : '/storixicon.png';
    const iconAbs = /^https?:\/\//.test(iconRaw)
      ? iconRaw
      : new URL(iconRaw, window.location.origin).href;

    fresh.slice(0, 3).forEach((it) => {
      const eventLabel =
        it.type === 'order'
          ? 'New order'
          : it.type === 'delivery'
            ? 'Delivery update'
            : 'Activity';
      // Pattern: "Acme Co · New order" so the company is always visible
      // on the system toast (Android shows app name as a separate line,
      // but desktop Chrome / iOS Safari fold it into the title).
      const title = `${brand} · ${eventLabel}`;
      const body = it.title || it.summary || '';
      const url = it.type === 'delivery' ? '/deliveries' : '/orders';
      browserNotify.notify({
        title,
        body,
        url,
        tag: `${it.type}-${it.id}`,
        icon: iconAbs,
        badge: iconAbs,
      });
    });
    const newest = new Date(fresh[0].date).getTime();
    lastNotifiedAtRef.current = newest;
    localStorage.setItem(NOTIFIED_KEY, String(newest));
  }, [data, browserNotify, company]);

  // Click outside to close.
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Mark all as seen when the dropdown opens.
  const markSeen = () => {
    const ts = Date.now();
    localStorage.setItem(SEEN_KEY, String(ts));
    setSeenAt(ts);
  };

  const items = data?.items || [];
  const unreadCount = useMemo(
    () => items.filter((it) => new Date(it.date).getTime() > seenAt).length,
    [items, seenAt],
  );

  const onClickItem = (it) => {
    setOpen(false);
    if (it.type === 'order') navigate('/orders', { state: { openOrderId: it.id } });
    else if (it.type === 'delivery') navigate('/deliveries');
  };

  return (
    <div className="relative" ref={wrapRef}>
      <button
        aria-label="Notifications"
        onClick={() => {
          setOpen((v) => {
            const next = !v;
            if (next) markSeen();
            return next;
          });
        }}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/70 text-slate-600 backdrop-blur transition hover:bg-white hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-white"
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-gradient-to-br from-rose-500 to-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-950">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile-only dim backdrop — taps close the panel via the
              existing click-outside handler. Hidden at sm+ so the
              desktop dropdown feels like a popover, not a modal. */}
          <div
            className="fixed inset-0 z-20 bg-slate-950/40 backdrop-blur-sm sm:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            className={
              'z-30 overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/90 ' +
              // Mobile: fixed full-width with a comfy gutter, anchored
              // below the top bar so it doesn't fight the safe-area inset.
              'fixed left-3 right-3 top-[64px] ' +
              // Desktop: original popover — anchored to the bell.
              'sm:absolute sm:left-auto sm:right-0 sm:top-11 sm:w-[360px]'
            }
          >
          <div className="flex items-center justify-between border-b border-slate-200/70 px-4 py-3 dark:border-slate-800/70">
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Activity · last 24h
              </div>
              {data && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {fmt(data.counts.orders)} new order
                  {data.counts.orders === 1 ? '' : 's'} ·{' '}
                  {fmt(data.counts.deliveries)} delivered
                </div>
              )}
            </div>
            <button
              onClick={load}
              title="Refresh"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {loading ? <Spinner size={13} /> : <RefreshCw size={13} />}
            </button>
          </div>

          <div className="max-h-[420px] overflow-y-auto">
            {error ? (
              <div className="px-4 py-8 text-center text-sm text-rose-500">
                {error}
              </div>
            ) : items.length === 0 && !loading ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                <Inbox size={28} className="opacity-60" />
                <div className="text-sm">No new activity</div>
                <div className="text-[11px]">
                  New orders and deliveries from the last 24 hours show up here
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {items.map((it) => {
                  const isUnread = new Date(it.date).getTime() > seenAt;
                  return (
                    <li
                      key={`${it.type}-${it.id}`}
                      onClick={() => onClickItem(it)}
                      className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition hover:bg-slate-50/70 dark:hover:bg-slate-900/40 ${
                        isUnread ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                      }`}
                    >
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${
                          it.type === 'order'
                            ? 'bg-indigo-500/10 text-indigo-600 ring-indigo-500/20 dark:text-indigo-300'
                            : 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:text-emerald-300'
                        }`}
                      >
                        {it.type === 'order' ? (
                          <ShoppingBag size={14} />
                        ) : (
                          <PackageCheck size={14} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {it.type === 'order'
                              ? `New order #${it.number || it.id}`
                              : `Delivered · ${it.status}`}
                          </span>
                          {isUnread && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                          )}
                        </div>
                        <div className="truncate text-xs text-slate-600 dark:text-slate-300">
                          {it.type === 'order'
                            ? `${it.customer}${it.city ? ` · ${it.city}` : ''}`
                            : it.recipient}
                        </div>
                        {it.type === 'order' && it.customerId && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {it.customerSegment && (
                              <span
                                className={clsx(
                                  'inline-block rounded-md px-1.5 py-0.5 text-[9px] font-bold capitalize ring-1',
                                  SEGMENT_TONE[it.customerSegment] ||
                                    SEGMENT_TONE.bronze,
                                )}
                              >
                                {it.customerSegment}
                              </span>
                            )}
                            {it.customerStars > 0 && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-700 ring-1 ring-amber-500/30 dark:text-amber-300">
                                {it.customerStars}
                                <Star size={8} className="fill-current" />
                              </span>
                            )}
                            {it.customerTotalOrders > 0 && (
                              <span className="rounded-md bg-slate-500/10 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 ring-1 ring-slate-500/20 dark:text-slate-300">
                                {it.customerTotalOrders}{' '}
                                {it.customerTotalOrders === 1 ? 'order' : 'orders'}
                              </span>
                            )}
                            {it.customerIsBlocked && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 ring-1 ring-rose-500/30 dark:text-rose-300">
                                <Ban size={8} /> blocked
                              </span>
                            )}
                            {(it.customerTags || [])
                              .filter(
                                (t) =>
                                  t !== 'blocked' &&
                                  t !== 'new' &&
                                  t !== it.customerSegment,
                              )
                              .slice(0, 3)
                              .map((t) => (
                                <span
                                  key={t}
                                  className={clsx(
                                    'inline-block rounded-md px-1.5 py-0.5 text-[9px] font-bold ring-1',
                                    TAG_TONE[t] ||
                                      'bg-slate-500/10 text-slate-600 ring-slate-500/20 dark:text-slate-400',
                                  )}
                                >
                                  {t}
                                </span>
                              ))}
                          </div>
                        )}
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{timeAgo(it.date)}</span>
                          <span className="font-medium tabular-nums text-slate-700 dark:text-slate-200">
                            ৳ {fmt(it.type === 'order' ? it.total : it.amount)}
                          </span>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          </div>
        </>
      )}
    </div>
  );
}
