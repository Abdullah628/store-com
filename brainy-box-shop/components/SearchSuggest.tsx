'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Search, Loader2 } from 'lucide-react';
import { fmtPrice } from '@/lib/format';
import { fetchSearchSuggestions, type SearchSuggestItem } from '@/lib/clientApi';
import SmartImage from '@/components/shared/SmartImage';

const DEBOUNCE_MS = 220;
const MIN_CHARS = 2;

/**
 * Topbar search box with a live "as you type" suggestions dropdown —
 * no Enter required. Results come back from the backend already
 * relevance-ranked (closest/prefix match first); this component just
 * debounces the keystrokes, shows the dropdown, and handles keyboard
 * navigation. Pressing Enter (or clicking "See all results") still
 * falls through to the full /search page.
 */
export default function SearchSuggest() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<SearchSuggestItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.length < MIN_CHARS) {
      setItems([]);
      setLoading(false);
      abortRef.current?.abort();
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      fetchSearchSuggestions(q, controller.signal)
        .then((results) => {
          if (controller.signal.aborted) return;
          setItems(results);
          setActiveIndex(-1);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  function goToResults(q: string) {
    setOpen(false);
    router.push(`/search?q=${encodeURIComponent(q)}`);
  }

  function goToProduct(item: SearchSuggestItem) {
    setOpen(false);
    router.push(`/products/${item.slug}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      setOpen(true);
      setActiveIndex((i) => (i + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      setActiveIndex((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && items[activeIndex]) {
        goToProduct(items[activeIndex]);
      } else if (query.trim()) {
        goToResults(query.trim());
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const showDropdown = open && query.trim().length >= MIN_CHARS;

  return (
    <div ref={rootRef} className="relative hidden items-center md:flex">
      <label htmlFor="hdr-search" className="sr-only">
        Search products
      </label>
      <div className="relative">
        {loading ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-ink-500" />
        ) : (
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-500" />
        )}
        <input
          id="hdr-search"
          name="q"
          type="search"
          placeholder="What are you looking for?"
          autoComplete="off"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls="hdr-search-suggestions"
          aria-autocomplete="list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-10 w-full max-w-xs rounded-full border border-ink-200 bg-white pl-4 pr-10 text-sm placeholder:text-ink-500 focus:border-ink-400 focus:outline-none lg:w-72"
        />
      </div>

      {showDropdown ? (
        <div
          id="hdr-search-suggestions"
          role="listbox"
          className="absolute right-0 top-full z-20 mt-2 max-h-[28rem] w-[22rem] overflow-y-auto rounded-2xl border border-ink-100 bg-white p-2 shadow-xl"
        >
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-ink-500">
              {loading ? 'Searching…' : `No products found for "${query.trim()}".`}
            </p>
          ) : (
            <>
              <ul>
                {items.map((item, idx) => (
                  <li key={item.id}>
                    <Link
                      href={`/products/${item.slug}`}
                      role="option"
                      aria-selected={idx === activeIndex}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => setOpen(false)}
                      className={`flex items-center gap-3 rounded-xl px-2 py-2 ${
                        idx === activeIndex ? 'bg-ink-100' : 'hover:bg-ink-50'
                      }`}
                    >
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-50">
                        <SmartImage
                          src={item.image?.src || ''}
                          alt={item.image?.alt || item.name}
                          sizes="48px"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-1 text-sm font-medium text-ink-900">
                          {item.name}
                        </p>
                        <div className="mt-0.5 flex items-center gap-2 text-xs">
                          <span className="font-semibold text-ink-900">
                            {fmtPrice(item.onSale ? item.salePrice : item.price)}
                          </span>
                          {item.onSale && item.regularPrice ? (
                            <span className="text-ink-500 line-through">
                              {fmtPrice(item.regularPrice)}
                            </span>
                          ) : null}
                          <span
                            className={
                              item.stockStatus === 'outofstock'
                                ? 'text-red-500'
                                : 'text-green-600'
                            }
                          >
                            {item.stockStatus === 'outofstock'
                              ? 'Out of stock'
                              : item.stockQuantity != null
                                ? `${item.stockQuantity} in stock`
                                : 'In stock'}
                          </span>
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => goToResults(query.trim())}
                className="mt-1 block w-full rounded-xl px-3 py-2 text-center text-sm font-medium text-brand-primary hover:bg-ink-50"
              >
                See all results for &ldquo;{query.trim()}&rdquo;
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
