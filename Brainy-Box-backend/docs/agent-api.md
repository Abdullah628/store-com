# Agent API

A small, external-facing API for trusted server-to-server callers — delivery
couriers, support tools, or an AI/voice agent — to read and manage a
company's store data without a portal login. Authenticated by a per-company
API key instead of the staff JWT flow the rest of the backend uses.

Base URL: `https://<your-api-host>/api/agent` (locally: `http://localhost:4000/api/agent`)

Every list endpoint filters and paginates **server-side** — pass `page`/
`perPage` plus whatever filters that resource supports, and you get back
only the rows you asked for, projected to the fields most callers need.
That's deliberate: a token-metered caller (an LLM-driven agent) pays for
every byte it reads back, so this API is built to answer "does this exist /
what is it" as cheaply as possible rather than dumping full records by
default. Use `GET /search` when you don't know which resource to look in
first.

---

## Authentication

Every request must include the company's agent key in a header:

```
X-Agent-Api-Key: <key>
```

- The key is **per-company** — it identifies which tenant's data you can
  see. There's no separate company id to pass anywhere.
- Missing or invalid key → `401 Unauthorized`.
- Treat the key like a password — server-to-server use only, never embedded
  in a browser or mobile app a customer could extract it from.

### Getting a key

An operator generates it from the backend (not available via any HTTP
endpoint — deliberately not self-service over the API):

```bash
npm run agent:key -- <company-slug>
```

The key is printed **once**. Only its hash is stored, so it cannot be
recovered or displayed again afterward — if it's lost, rotate it:

```bash
npm run agent:key -- <company-slug> --rotate
```

`--rotate` immediately invalidates the previous key for that company.

---

## Scope — admin vs. customer

Two optional headers narrow what a request is allowed to do — the
mechanism a voice/chat agent uses to say "I'm now acting on behalf of the
person on the phone" without a separate login per customer.

| Header | Values | Effect |
|---|---|---|
| `X-Agent-Scope` | `admin` (default) | Full company-wide access — every customer, every order, dashboard/finance, writes everywhere. |
| `X-Agent-Scope` | `customer` | Requires `X-Agent-Customer-Phone`. Every request is hard-scoped to that ONE shopper. List/dashboard/finance endpoints refuse with `403` regardless of query params. A request touching another customer's data (e.g. someone else's order id) returns `404`, not `403` — it doesn't confirm the record even exists. |
| `X-Agent-Customer-Phone` | any phone format | Only read in `customer` scope. Matched by the same last-10-digit rule the rest of the app uses (`phoneKey`), so any format resolves the same customer. Unrecognised phone → `404` (the API key is still valid; there's just no such customer). |

```bash
curl "$BASE/customers/me" \
  -H "X-Agent-Api-Key: <key>" \
  -H "X-Agent-Scope: customer" \
  -H "X-Agent-Customer-Phone: 01712345678"
```

---

## `GET /search`

One aggregated, capped lookup across every resource — no round-trip per
resource type needed to answer "does this exist."

**Query:** `q` (required), `types` (comma-separated subset of
`products,orders,customers,coupons`, default = all).

Substring-matches `q` against products (name/SKU), orders (number/customer
name/phone/email), and — admin scope only — customers (name/phone/email)
and coupon codes. Capped at 5 results per type. In customer scope, only
products and the caller's own orders are searched; `customers`/`coupons`
are silently omitted.

```bash
curl "$BASE/search?q=wooden%20truck" -H "X-Agent-Api-Key: <key>"
```

---

## Products

Catalog reads are open to both scopes; writes are company-wide and
therefore admin-only.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/products` | Filters: `q` (name/SKU), `status`, `category` (slug or id), `stock` (`in`/`low`/`out`), `minPrice`, `maxPrice`, `page`, `perPage` (default 20, max 100). Returns a trimmed projection per item. |
| `GET` | `/products/:id` | Full product object. `:id` is a WooCommerce id or an exact SKU. |
| `POST` | `/products` | Admin only. Same body shape as the portal's product-create form. |
| `PATCH` | `/products/:id` | Admin only. Partial update. |
| `DELETE` | `/products/:id` | Admin only. Same archive/trash behaviour as the portal's delete button. |

```bash
curl "$BASE/products?stock=in&maxPrice=1000&perPage=5" -H "X-Agent-Api-Key: <key>"
```

---

## Orders

| Method | Path | Notes |
|---|---|---|
| `GET` | `/orders` | Filters: `startDate`, `endDate`, `status`, `archive` (`active` default / `archived` / `all`), `q` (order number/name/phone/email), `page`, `perPage`. Customer scope is always hard-filtered to the caller's own orders on top of any other filter. |
| `GET` | `/orders/:id` | See below. Customer scope: an order that isn't the caller's own → `404`. |
| `POST` | `/orders` | Admin only. Same body shape as the portal's order-create form. |
| `PATCH` | `/orders/:id` | Admin only. Partial update — items, address, status, or any combination. |
| `POST` | `/orders/:id/archive` | Admin only. |
| `POST` | `/orders/:id/unarchive` | Admin only. |
| `POST` | `/orders/:id/notes` | Admin only. Body: `{ note, customer_note }`. Requires WooCommerce connected. |

### `GET /orders/:id`

`:id` is the order's WooCommerce id, human-readable order number, or local
`L-xxxx` id — whichever you have is fine, all three are checked.

```bash
curl -H "X-Agent-Api-Key: <key>" $BASE/orders/9001
```

```json
{
  "token": "9001",
  "number": "9001",
  "status": "processing",
  "date": "2026-09-11T05:46:03.867Z",
  "total": "2436",
  "currency": "BDT",
  "itemCount": 1,
  "items": [
    {
      "name": "BrainyBox Logic Puzzle Cube",
      "quantity": 1,
      "total": "2436",
      "image": "https://example.com/api/uploads/.../puzzle-cube.png",
      "productId": 1000,
      "variationId": 0,
      "unitPrice": 2436
    }
  ],
  "phone": "01711223344",
  "consignmentId": "",
  "shipped": false,
  "pathaoStatus": "",
  "customerName": "Nusrat Jahan",
  "customerEmail": "nusrat.jahan@example.test",
  "customerPhone": "01711223344"
}
```

**Errors:**

| Status | Body | Meaning |
|---|---|---|
| `401` | `{ "error": "X-Agent-Api-Key header required" }` | No key was sent. |
| `401` | `{ "error": "Invalid API key" }` | Key doesn't match any active company. |
| `404` | `{ "error": "Order not found" }` | No order matches `:id` — or (customer scope) it exists but isn't the caller's. |

---

## Customers & children

Company-wide lookups are admin-only; any caller can always reach their own
profile via `/me`.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/customers` | Admin only. Filters: `segment`, `minStars`, `tag`, `blocked`, `ordered` (`yes`/`no`), `q` (name/phone/email), `sort` (`recent`/`spent`/`orders`/`stars`), `page`, `perPage` — same filters as the portal's Customers page. |
| `GET` | `/customers/:id` | Admin only. Full record, including `children`. |
| `POST` | `/customers` | Admin only. `phone` required; duplicate phones (any format) → `409`. |
| `PATCH` | `/customers/:id` | Admin only. |
| `DELETE` | `/customers/:id` | Admin only. Soft-delete (archive). |
| `POST` | `/customers/:id/children` | Admin only. Body: `{ name, gender, dob, notes }`. |
| `PATCH` | `/customers/:id/children/:childId` | Admin only. |
| `DELETE` | `/customers/:id/children/:childId` | Admin only. |
| `GET` | `/customers/me` | Customer scope only. The caller's own profile. |
| `PATCH` | `/customers/me` | Customer scope only. Self-edit of contact/address fields — never `isBlocked`/tags. |
| `POST` | `/customers/me/children` | Customer scope only. |
| `PATCH` | `/customers/me/children/:childId` | Customer scope only. |
| `DELETE` | `/customers/me/children/:childId` | Customer scope only. |

```bash
curl "$BASE/customers/me" \
  -H "X-Agent-Api-Key: <key>" \
  -H "X-Agent-Scope: customer" \
  -H "X-Agent-Customer-Phone: 01712345678"
```

---

## Coupons

Code lookup works in both scopes; everything else is admin-only.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/coupons/code/:code` | Admin scope: raw coupon record. Customer scope: an **eligibility check for themselves** instead (never the raw doc) — add `?subtotal=` for the exact discount amount. |
| `GET` | `/coupons` | Admin only. Filter: `active` (`true`/`false`), plus `page`/`perPage`. |
| `POST` | `/coupons` | Admin only. |
| `PATCH` | `/coupons/:id` | Admin only. |
| `POST` | `/coupons/issue` | Admin only. Body: `{ customerId, code }` — issues/reuses a personal code for that customer via the same resolver the popup lead-capture flow uses. |

```bash
curl "$BASE/coupons/code/WELCOME10?subtotal=1500" \
  -H "X-Agent-Api-Key: <key>" \
  -H "X-Agent-Scope: customer" \
  -H "X-Agent-Customer-Phone: 01712345678"
```

---

## Carts

Read + archive only — carts are written exclusively by the storefront sync
and order-creation flows, never here (same convention as the portal).

| Method | Path | Notes |
|---|---|---|
| `GET` | `/carts` | Admin only. Filters: `status`, `identified`, `q`, `page`, `perPage`. |
| `GET` | `/carts/:id` | Admin only. |
| `GET` | `/carts/me` | Customer scope only. The caller's own current cart. |
| `POST` | `/carts/:id/archive` | Admin only. |
| `POST` | `/carts/:id/restore` | Admin only. |

---

## Dashboard & finance

Admin scope only, always — a customer-scoped caller never sees these
regardless of query params.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/dashboard` | Sales/order analytics. Optional `startDate`/`endDate`. Same shape and cache as the portal's own dashboard. |
| `GET` | `/finance/capital` | Capital ledger entries. Filters: `fromDate`, `toDate`, `type`. |
| `GET` | `/finance/balance` | Current capital ledger balance by type. |
| `GET` | `/finance/business-value` | Net business value — capital + inventory-at-cost + in-transit stock, net of manual expenses. |

---

## Notes

- List endpoints read from the same cached/mirrored data source the portal
  itself reads from — they don't depend on WooCommerce being reachable at
  request time.
- There's no rate limiting specific to this API today; it inherits whatever
  is configured at the reverse-proxy layer for the rest of `/api/*`.
- Writes are attributed to a synthetic `agent:admin` / `agent:customer:<id>`
  marker rather than a staff user, since there is no logged-in user behind
  this API.
- Not yet covered: automations, vendors, purchase orders, expenses, and
  staff-user management — those stay portal-only for now.
