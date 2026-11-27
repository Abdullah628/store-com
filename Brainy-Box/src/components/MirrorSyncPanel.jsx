import { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  Database,
  CheckCircle2,
  AlertTriangle,
  UploadCloud,
  Clock,
  Image as ImageIcon,
  Server,
  Globe,
  PlugZap,
  Unplug,
} from 'lucide-react';
import Spinner from './Spinner.jsx';
import { useToast } from './Toast.jsx';
import {
  triggerMirrorSync,
  fetchMirrorStatus,
  setMirrorEnabled,
  syncMirrorImages,
  setImageSource,
  setWooDisconnected,
  fetchWritebackStatus,
  retryWriteback,
} from '../api/client.js';

// Data-mirror control panel. Lets the merchant pull all WooCommerce +
// Pathao data into our DB (with images), watch per-entity sync status,
// and flip whether the portal + storefront serve from the mirror.
//
// Drop into the Storefront settings page.

const ENTITY_LABELS = {
  'woo:products': 'Products',
  'woo:categories': 'Categories',
  'woo:tags': 'Tags',
  'woo:reviews': 'Reviews',
  'woo:orders': 'Orders',
  'pathao:consignments': 'Pathao deliveries',
  'pathao:refdata': 'Pathao reference data',
};

export default function MirrorSyncPanel() {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [wb, setWb] = useState(null); // write-back queue status
  const [retrying, setRetrying] = useState(false);
  const [syncingImages, setSyncingImages] = useState(false);
  const [imgSource, setImgSource] = useState('server');
  const toast = useToast();
  const pollRef = useRef(null);

  async function load() {
    try {
      const data = await fetchMirrorStatus();
      setStatus(data);
      if (data.imageSource) setImgSource(data.imageSource);
      // Keep polling while any entity is still running.
      const anyRunning = (data.items || []).some((i) => i.status === 'running' || i.lockedAt);
      if (anyRunning && !pollRef.current) {
        pollRef.current = setInterval(load, 3000);
      } else if (!anyRunning && pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setSyncing(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load sync status.');
    } finally {
      setLoading(false);
    }
  }

  async function loadWriteback() {
    try {
      setWb(await fetchWritebackStatus());
    } catch {
      // Non-fatal — the write-back panel just won't render.
    }
  }

  useEffect(() => {
    load();
    loadWriteback();
    // Refresh the queue counts periodically so pending/failed stay current.
    const wbPoll = setInterval(loadWriteback, 10000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
      clearInterval(wbPoll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRetry() {
    setRetrying(true);
    try {
      const r = await retryWriteback();
      toast.success(`Re-queued ${r.requeued || 0} change(s) for WooCommerce.`);
      setTimeout(loadWriteback, 1200);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not retry.');
    } finally {
      setRetrying(false);
    }
  }

  async function handleSyncImages() {
    setSyncingImages(true);
    try {
      await syncMirrorImages();
      toast.success('Downloading product & category images to our server…');
      if (!pollRef.current) pollRef.current = setInterval(load, 3000);
      setTimeout(load, 1500);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not start image sync.');
    } finally {
      setSyncingImages(false);
    }
  }

  async function handleImageSource(next) {
    const prev = imgSource;
    setImgSource(next); // optimistic
    try {
      await setImageSource(next);
      toast.success(
        next === 'server'
          ? 'Images now served from our server.'
          : 'Images now served from WordPress (WooCommerce).',
      );
    } catch (err) {
      setImgSource(prev); // revert on failure
      toast.error(err.response?.data?.error || 'Could not change image source.');
    }
  }

  async function handleSync() {
    setSyncing(true);
    try {
      await triggerMirrorSync();
      toast.success('Sync started — pulling data + images from WooCommerce & Pathao.');
      // Begin polling.
      if (!pollRef.current) pollRef.current = setInterval(load, 3000);
      setTimeout(load, 1500);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not start sync.');
      setSyncing(false);
    }
  }

  async function handleToggle() {
    const next = !status?.mirrorEnabled;
    try {
      await setMirrorEnabled(next);
      setStatus((s) => ({ ...s, mirrorEnabled: next }));
      toast.success(
        next
          ? 'Now serving products, orders & deliveries from our database.'
          : 'Switched back to reading live from WooCommerce / Pathao.',
      );
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not change setting.');
    }
  }

  async function handleDisconnect() {
    const next = !status?.wooDisconnected;
    if (next) {
      const ok = window.confirm(
        'Disconnect WooCommerce & WordPress?\n\n' +
          'Your store will run entirely from our database and the portal. ' +
          'New orders, product edits and stock changes will NOT be sent to ' +
          'WooCommerce anymore. You can reconnect any time.\n\n' +
          'Make sure you have run a full sync first.',
      );
      if (!ok) return;
    }
    try {
      const r = await setWooDisconnected(next);
      // Disconnecting also implies serving from our DB.
      setStatus((s) => ({
        ...s,
        wooDisconnected: next,
        mirrorEnabled: next ? true : s?.mirrorEnabled,
      }));
      toast.success(
        next
          ? 'WooCommerce disconnected — running fully from our database.'
          : 'WooCommerce reconnected — changes will sync to it again.',
      );
      return r;
    } catch (err) {
      toast.error(
        err.response?.data?.error || 'Could not change the connection.',
      );
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-slate-500">
        <Spinner size={16} /> Loading sync status…
      </div>
    );
  }

  const items = status?.items || [];
  const lastSynced = status?.mirrorLastSyncedAt
    ? new Date(status.mirrorLastSyncedAt).toLocaleString()
    : 'never';

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-md bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400">
            <Database size={18} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Data mirror
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Store all WooCommerce + Pathao data (and images) in our database.
              Last synced: {lastSynced}.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSync}
          disabled={syncing}
          className="inline-flex shrink-0 items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {syncing ? <Spinner size={14} /> : <RefreshCw size={14} />}
          {syncing ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {/* Read-source toggle */}
      <label className="mt-4 flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <input
          type="checkbox"
          checked={!!status?.mirrorEnabled}
          onChange={handleToggle}
          className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
        />
        <span className="flex-1">
          <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">
            Serve from our database
          </span>
          <span className="block text-xs text-slate-500">
            When on, the portal &amp; storefront read products / orders /
            deliveries from the mirror instead of live WooCommerce / Pathao.
            Run a sync first. Reversible any time.
          </span>
        </span>
      </label>

      {/* WooCommerce / WordPress master switch — full standalone mode. */}
      <div
        className={`mt-3 rounded-lg border p-3 ${
          status?.wooDisconnected
            ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20'
            : 'border-slate-200 dark:border-slate-700'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <span
              className={`mt-0.5 ${
                status?.wooDisconnected ? 'text-amber-600' : 'text-slate-500'
              }`}
            >
              {status?.wooDisconnected ? (
                <Unplug size={16} />
              ) : (
                <PlugZap size={16} />
              )}
            </span>
            <div>
              <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                WooCommerce &amp; WordPress connection
              </span>
              <span className="block text-xs text-slate-500">
                {status?.wooDisconnected
                  ? 'Disconnected — everything runs from our database & the portal. No orders, product edits or stock changes are sent to WooCommerce.'
                  : 'Connected — the store syncs with WooCommerce. Turn this off to run fully standalone (our database becomes the only source of truth).'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDisconnect}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              status?.wooDisconnected
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-amber-400 text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-900/30'
            }`}
          >
            {status?.wooDisconnected ? (
              <>
                <PlugZap size={13} /> Reconnect
              </>
            ) : (
              <>
                <Unplug size={13} /> Disconnect
              </>
            )}
          </button>
        </div>
      </div>

      {/* Image source: our server vs WordPress */}
      <div className="mt-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ImageIcon size={15} className="text-slate-500" />
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Product images from
            </span>
          </div>
          <button
            type="button"
            onClick={handleSyncImages}
            disabled={syncingImages}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200"
          >
            {syncingImages ? <Spinner size={11} /> : <ImageIcon size={11} />}
            Sync images
          </button>
        </div>
        {/* Segmented toggle: our server | WordPress */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleImageSource('server')}
            className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition ${
              imgSource === 'server'
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <Server size={13} /> Our server
          </button>
          <button
            type="button"
            onClick={() => handleImageSource('wordpress')}
            className={`flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition ${
              imgSource === 'wordpress'
                ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <Globe size={13} /> WordPress
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {imgSource === 'server'
            ? 'Images load from our own server (uploads/<company>/products/…). Independent of WordPress uptime. Run “Sync images” after adding products so their images are downloaded. Any image not yet downloaded falls back to the WordPress URL automatically.'
            : 'Images load directly from the original WooCommerce / WordPress URLs.'}
        </p>

        {/* Image-sync report */}
        {status?.imageReport && (
          <div className="mt-3 rounded-md bg-slate-50 p-3 dark:bg-slate-800/50">
            <div className="flex items-center gap-2">
              {status.imageReport.complete ? (
                <CheckCircle2 size={13} className="text-emerald-600" />
              ) : (
                <AlertTriangle size={13} className="text-amber-600" />
              )}
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {status.imageReport.complete
                  ? 'All product images synced to our server'
                  : `${status.imageReport.productsMissingLocal} product(s) still need images`}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400 sm:grid-cols-3">
              <ReportStat
                label="Products with images"
                value={`${status.imageReport.productsWithLocal}/${status.imageReport.productsWithImages}`}
              />
              <ReportStat
                label="Image files"
                value={status.imageReport.totalImageFiles}
              />
              <ReportStat
                label="Categories"
                value={`${status.imageReport.categoriesWithLocal}/${status.imageReport.categories}`}
              />
            </div>
            {/* Progress bar */}
            {status.imageReport.productsWithImages > 0 && (
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className={`h-full rounded-full ${
                    status.imageReport.complete
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                  }`}
                  style={{
                    width: `${Math.round(
                      (status.imageReport.productsWithLocal /
                        status.imageReport.productsWithImages) *
                        100,
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Per-entity status */}
      {items.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {items.map((it) => (
            <div
              key={it.syncType}
              className="flex items-center justify-between rounded-md border border-slate-100 px-3 py-2 text-xs dark:border-slate-800"
            >
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {ENTITY_LABELS[it.syncType] || it.syncType}
              </span>
              <StatusBadge it={it} />
            </div>
          ))}
        </div>
      )}

      {/* DB-first write-back queue: changes made in our DB waiting to be
          pushed up to WooCommerce (populated once DB-first writes are on). */}
      {wb && (wb.queued > 0 || wb.failed > 0 || wb.running > 0) && (
        <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UploadCloud size={15} className="text-sky-600" />
              <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Pending sync to WooCommerce
              </span>
            </div>
            {wb.failed > 0 && (
              <button
                type="button"
                onClick={handleRetry}
                disabled={retrying}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200"
              >
                {retrying ? <Spinner size={11} /> : <RefreshCw size={11} />}
                Retry failed
              </button>
            )}
          </div>
          {wb.wooReachable === false && (
            <div className="mt-2 flex items-center gap-2 rounded-md bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
              <AlertTriangle size={13} />
              WooCommerce is offline — changes are saved in our database and
              will sync automatically when it&apos;s back.
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2 text-xs">
            {wb.queued > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                <Clock size={11} /> {wb.queued} waiting
              </span>
            )}
            {wb.running > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700 dark:bg-sky-900/30 dark:text-sky-300">
                <Spinner size={11} /> {wb.running} pushing
              </span>
            )}
            {wb.failed > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-medium text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                <AlertTriangle size={11} /> {wb.failed} failed
              </span>
            )}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Changes are saved to our database instantly and pushed to
            WooCommerce in the background. If WooCommerce is offline they stay
            queued and sync automatically when it&apos;s back.
          </p>
        </div>
      )}
    </section>
  );
}

function ReportStat({ label, value }) {
  return (
    <div className="flex flex-col">
      <span className="font-semibold text-slate-800 dark:text-slate-200">
        {value}
      </span>
      <span className="text-slate-500">{label}</span>
    </div>
  );
}

function StatusBadge({ it }) {
  if (it.status === 'running' || it.lockedAt) {
    return (
      <span className="inline-flex items-center gap-1 text-indigo-600">
        <Spinner size={11} /> syncing
      </span>
    );
  }
  if (it.status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 text-rose-600" title={it.lastError}>
        <AlertTriangle size={12} /> error
      </span>
    );
  }
  const c = it.counts || {};
  const total = (c.inserted || 0) + (c.updated || 0);
  return (
    <span className="inline-flex items-center gap-1 text-emerald-600">
      <CheckCircle2 size={12} /> {total} synced
    </span>
  );
}
