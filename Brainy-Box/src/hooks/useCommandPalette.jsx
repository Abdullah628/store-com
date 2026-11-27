import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  fetchProducts,
  fetchOrders,
  fetchAllInvoices,
  fetchAllCostLots,
  fetchExpenses,
  fetchAllMerchantOrders,
  fetchCustomers,
  fetchVendors,
  fetchPurchaseOrders,
  fetchCapitalEntries,
  fetchUsers,
  fetchAutomations,
} from '../api/client.js';
import { daysAgo, isoDay } from '../utils/dateRange.js';

const Ctx = createContext(null);

const SEARCH_RANGE = () => ({
  startDate: isoDay(daysAgo(89)),
  endDate: isoDay(new Date()),
});

const EMPTY = {
  products: [],
  orders: [],
  invoices: [],
  costLots: [],
  expenses: [],
  deliveries: [],
  customers: [],
  vendors: [],
  purchaseOrders: [],
  capitalEntries: [],
  users: [],
  automations: [],
};

export function CommandPaletteProvider({ children }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    const range = SEARCH_RANGE();
    try {
      const [
        products,
        orders,
        invoices,
        costLots,
        expenses,
        deliveries,
        customers,
        vendors,
        purchaseOrders,
        capitalEntries,
        users,
        automations,
      ] = await Promise.allSettled([
        fetchProducts(),
        fetchOrders({ startDate: range.startDate, endDate: range.endDate }),
        fetchAllInvoices({ fromDate: range.startDate, toDate: range.endDate }),
        fetchAllCostLots(),
        fetchExpenses({ fromDate: range.startDate, toDate: range.endDate }),
        fetchAllMerchantOrders({
          fromDate: range.startDate,
          toDate: range.endDate,
        }),
        fetchCustomers(),
        fetchVendors(),
        fetchPurchaseOrders(),
        fetchCapitalEntries({
          fromDate: range.startDate,
          toDate: range.endDate,
        }),
        fetchUsers(),
        fetchAutomations(),
      ]);
      const pick = (settled, key = 'items') =>
        settled.status === 'fulfilled'
          ? settled.value?.[key] || settled.value?.data || settled.value || []
          : [];
      setData({
        products: pick(products),
        orders: pick(orders),
        invoices: invoices.status === 'fulfilled' ? invoices.value.data || [] : [],
        costLots: pick(costLots),
        expenses: pick(expenses),
        deliveries:
          deliveries.status === 'fulfilled' ? deliveries.value.data || [] : [],
        customers: pick(customers),
        vendors: pick(vendors),
        purchaseOrders: pick(purchaseOrders),
        capitalEntries: pick(capitalEntries),
        users: pick(users),
        automations: pick(automations),
      });
      setLoaded(true);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Lazy-load on first open.
  useEffect(() => {
    if (open && !loaded && !loading) {
      reload();
    }
  }, [open, loaded, loading, reload]);

  // Global hotkey: Cmd+K, Ctrl+K, or `/` (when not typing in an input).
  useEffect(() => {
    const onKey = (e) => {
      const isModK =
        (e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey);
      const isSlash =
        e.key === '/' &&
        !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) &&
        !document.activeElement?.isContentEditable;

      if (isModK || isSlash) {
        e.preventDefault();
        setOpen(true);
      }
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Ctx.Provider
      value={{
        open,
        setOpen,
        data,
        loading,
        loaded,
        error,
        reload,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useCommandPalette() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCommandPalette must be inside CommandPaletteProvider');
  return ctx;
}
