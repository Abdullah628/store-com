// Structured description of every /api/agent/* endpoint — the single
// source of truth for both the Developers page's drill-down UI
// (pages/Developers.jsx) and the downloadable Postman collection
// (buildAgentPostmanCollection below). Keep this in sync with the actual
// routes in backend/src/routes/agent.routes.js — nothing here is derived
// from the backend automatically.

const AUTH_ERRORS = [
  ['401', '{ "error": "X-Agent-Api-Key header required" }', 'No key was sent.'],
  ['401', '{ "error": "Invalid API key" }', "Key doesn't match any active company."],
];
const ADMIN_ONLY_ERROR = [
  '403',
  '{ "error": "This endpoint requires admin scope" }',
  'Called with X-Agent-Scope: customer.',
];
const CUSTOMER_ONLY_ERROR = [
  '403',
  '{ "error": "This endpoint requires customer scope" }',
  'Called without X-Agent-Scope: customer (or without X-Agent-Customer-Phone).',
];

export const AGENT_API_GROUPS = [
  {
    key: 'search',
    title: 'Search',
    subtitle: 'One call, every resource, capped results',
    endpoints: [
      {
        id: 'search.get',
        method: 'GET',
        path: '/search',
        scope: 'both',
        summary: 'Aggregated, capped search across products/orders/customers/coupons',
        description:
          'Substring-matches q against products (name/SKU), orders (number/customer name/phone/email), and — admin scope only — customers (name/phone/email) and coupon codes. Capped at 5 results per type so one call stays cheap regardless of store size. In customer scope, only products and the caller\'s own orders are searched; customers/coupons are silently omitted.',
        query: [
          { name: 'q', required: true, desc: 'Search text.' },
          { name: 'types', required: false, desc: 'Comma-separated subset of products,orders,customers,coupons. Default: all.' },
        ],
        exampleQuery: 'q=wooden%20truck',
        exampleResponse: `{
  "products": [
    { "id": 1000, "name": "BrainyBox Logic Puzzle Cube", "sku": "BB-1000", "price": "2436", "stock_status": "instock" }
  ],
  "orders": [
    { "id": 5077, "number": "5077", "status": "completed", "total": "13330.00" }
  ],
  "customers": [
    { "id": "6aa263807a643c6b2d01bee1", "name": "Nusrat Ahmed", "phone": "+8801888326003", "email": "", "segment": "silver" }
  ],
  "coupons": [
    { "id": "6aa90d075991e8ca3680414e", "code": "WELCOME10", "type": "percentage", "value": 10, "isActive": true }
  ]
}`,
        errors: [...AUTH_ERRORS, ['400', '{ "error": "q is required" }', 'No q param sent.']],
      },
    ],
  },

  {
    key: 'products',
    title: 'Products',
    subtitle: 'Reads open to both scopes; writes are admin-only',
    endpoints: [
      {
        id: 'products.list',
        method: 'GET',
        path: '/products',
        scope: 'both',
        summary: 'Filtered, paginated catalog search',
        description:
          "Filters server-side (unlike the portal's own product list, which fetches everything and filters in the browser). Returns a trimmed projection per item.",
        query: [
          { name: 'q', required: false, desc: 'Substring match on name or SKU.' },
          { name: 'status', required: false, desc: 'Exact match, e.g. publish/draft.' },
          { name: 'category', required: false, desc: 'Category slug or id.' },
          { name: 'stock', required: false, desc: 'in | low | out' },
          { name: 'minPrice', required: false, desc: 'Numeric.' },
          { name: 'maxPrice', required: false, desc: 'Numeric.' },
          { name: 'page', required: false, desc: 'Default 1.' },
          { name: 'perPage', required: false, desc: 'Default 20, max 100.' },
        ],
        exampleQuery: 'stock=in&maxPrice=1000&perPage=2',
        exampleResponse: `{
  "count": 12,
  "page": 1,
  "perPage": 2,
  "totalPages": 6,
  "items": [
    {
      "id": 1000,
      "name": "BrainyBox Logic Puzzle Cube",
      "slug": "brainybox-logic-puzzle-cube",
      "sku": "BB-1000",
      "status": "publish",
      "price": "2436",
      "regular_price": "2436",
      "sale_price": "",
      "stock_status": "instock",
      "stock_quantity": 1,
      "image": "https://example.com/uploads/puzzle-cube.png",
      "categories": ["Toys"]
    }
  ]
}`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'products.get',
        method: 'GET',
        path: '/products/:id',
        scope: 'both',
        summary: 'Full product detail',
        description: 'Full WooCommerce-shaped product object. :id can be the Woo id or an exact SKU.',
        pathParams: [{ name: 'id', desc: 'Woo product id, or an exact SKU.' }],
        exampleParams: { id: '1000' },
        exampleResponse: `{
  "id": 1000,
  "name": "BrainyBox Logic Puzzle Cube",
  "slug": "brainybox-logic-puzzle-cube",
  "status": "publish",
  "type": "simple",
  "sku": "BB-1000",
  "price": "2436",
  "regular_price": "2436",
  "sale_price": "",
  "stock_status": "instock",
  "stock_quantity": 1,
  "manage_stock": true,
  "images": [{ "src": "https://example.com/uploads/puzzle-cube.png" }],
  "categories": [{ "id": 20, "name": "Toys", "slug": "toys" }]
}`,
        errors: [...AUTH_ERRORS, ['404', '{ "error": "Product not found" }', 'No product matches :id.']],
      },
      {
        id: 'products.create',
        method: 'POST',
        path: '/products',
        scope: 'admin',
        summary: 'Create a product',
        description: "Same body shape as the portal's own product-create form.",
        body: {
          desc: 'At minimum name and a price. See the portal product editor for the full field list (categories, tags, images, stock, meta_data, …).',
          example: { name: 'Agent Test Widget', regular_price: '999', sku: 'AGENT-TEST-1' },
        },
        exampleResponse: `{
  "id": 9012,
  "name": "Agent Test Widget",
  "sku": "AGENT-TEST-1",
  "price": "999",
  "regular_price": "999",
  "stock_quantity": 0,
  "manage_stock": true,
  "stock_status": "outofstock",
  "images": [],
  "categories": []
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['409', '{ "error": "The slug \\u201c...\\u201d is already used by another product (\\u201c...\\u201d)." }', 'Slug collision.']],
      },
      {
        id: 'products.update',
        method: 'PATCH',
        path: '/products/:id',
        scope: 'admin',
        summary: 'Update a product',
        description: 'Partial update — send only the fields you\'re changing.',
        pathParams: [{ name: 'id', desc: 'Woo product id.' }],
        exampleParams: { id: '9012' },
        body: { desc: 'Any subset of the create fields.', example: { regular_price: '1099' } },
        exampleResponse: `{ "id": 9012, "name": "Agent Test Widget", "regular_price": "1099", "price": "1099" }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Product not found" }', '']],
      },
      {
        id: 'products.delete',
        method: 'DELETE',
        path: '/products/:id',
        scope: 'admin',
        summary: 'Archive / delete a product',
        description: "Same archive/trash behaviour as the portal's own delete button.",
        pathParams: [{ name: 'id', desc: 'Woo product id.' }],
        exampleParams: { id: '9012' },
        exampleResponse: `{ "id": 9012, "deleted": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
    ],
  },

  {
    key: 'orders',
    title: 'Orders',
    subtitle: 'Reads work in both scopes; writes are admin-only',
    endpoints: [
      {
        id: 'orders.list',
        method: 'GET',
        path: '/orders',
        scope: 'both',
        summary: 'Filtered, paginated order list',
        description:
          "In customer scope this is always hard-filtered to the caller's own orders — any other filter still applies on top of that.",
        query: [
          { name: 'startDate', required: false, desc: 'YYYY-MM-DD.' },
          { name: 'endDate', required: false, desc: 'YYYY-MM-DD.' },
          { name: 'status', required: false, desc: 'WooCommerce order status.' },
          { name: 'archive', required: false, desc: 'active (default) | archived | all' },
          { name: 'q', required: false, desc: 'Order number, customer name, phone, or email.' },
          { name: 'page', required: false, desc: 'Default 1.' },
          { name: 'perPage', required: false, desc: 'Default 20, max 100.' },
        ],
        exampleQuery: 'status=processing&perPage=2',
        exampleResponse: `{
  "count": 1,
  "page": 1,
  "perPage": 2,
  "totalPages": 1,
  "items": [
    {
      "id": 5091,
      "number": "5091",
      "status": "processing",
      "total": "5440.00",
      "currency": "BDT",
      "date_created": "2026-09-14T10:29:50.782Z",
      "customerName": "Imran Chowdhury",
      "customerPhone": "01641643904",
      "itemCount": 2,
      "archived": false
    }
  ]
}`,
        errors: AUTH_ERRORS,
      },
      {
        id: 'orders.get',
        method: 'GET',
        path: '/orders/:id',
        scope: 'both',
        summary: 'Order detail, tracking, and billing contact',
        description:
          ":id is the order's WooCommerce id, human-readable order number, or local L-xxxx id — whichever you have is fine, all three are checked. Customer scope: an order that isn't the caller's own returns 404.",
        pathParams: [{ name: 'id', desc: 'Woo id, order number, or local L-xxxx id.' }],
        exampleParams: { id: '9001' },
        exampleResponse: `{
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
      "image": "https://example.com/uploads/puzzle-cube.png",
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
}`,
        errors: [...AUTH_ERRORS, ['404', '{ "error": "Order not found" }', "No order matches :id — or (customer scope) it exists but isn't the caller's."]],
      },
      {
        id: 'orders.create',
        method: 'POST',
        path: '/orders',
        scope: 'admin',
        summary: 'Create an order',
        description: "Same body shape as the portal's own order-create form.",
        body: {
          desc: 'billing, shipping, line_items, and optionally status/coupon_code.',
          example: {
            billing: { first_name: 'Nusrat', last_name: 'Jahan', phone: '01711223344', city: 'Dhaka' },
            line_items: [{ product_id: 1000, quantity: 1 }],
          },
        },
        exampleResponse: `{ "id": -123456, "localId": "L14020", "status": "pending", "total": "2436", "_pendingWoo": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'orders.update',
        method: 'PATCH',
        path: '/orders/:id',
        scope: 'admin',
        summary: 'Update an order',
        description: 'Partial update — items, address, status, or any combination.',
        pathParams: [{ name: 'id', desc: 'Woo order id.' }],
        exampleParams: { id: '5109' },
        body: { desc: 'Any subset of billing/shipping/line_items/status/meta_data.', example: { status: 'completed' } },
        exampleResponse: `{ "id": 5109, "status": "completed" }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Order not found." }', '']],
      },
      {
        id: 'orders.archive',
        method: 'POST',
        path: '/orders/:id/archive',
        scope: 'admin',
        summary: 'Archive an order',
        pathParams: [{ name: 'id', desc: 'Woo order id.' }],
        exampleParams: { id: '5109' },
        exampleResponse: `{ "ok": true, "id": 5109, "archived": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'orders.unarchive',
        method: 'POST',
        path: '/orders/:id/unarchive',
        scope: 'admin',
        summary: 'Unarchive an order',
        pathParams: [{ name: 'id', desc: 'Woo order id.' }],
        exampleParams: { id: '5109' },
        exampleResponse: `{ "ok": true, "id": 5109, "archived": false }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'orders.notes',
        method: 'POST',
        path: '/orders/:id/notes',
        scope: 'admin',
        summary: 'Add an order note',
        description: 'Requires WooCommerce to be connected — this is a live write straight to Woo, not the DB-first mirror path.',
        pathParams: [{ name: 'id', desc: 'Woo order id.' }],
        exampleParams: { id: '5109' },
        body: { desc: '', example: { note: 'Confirmed delivery address by phone.', customer_note: false } },
        exampleResponse: `{ "id": 4021, "author": "system", "note": "Confirmed delivery address by phone.", "customer_note": false, "date_created": "2026-09-15T09:20:00" }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['400', '{ "error": "Order notes are not available while WooCommerce is disconnected." }', '']],
      },
    ],
  },

  {
    key: 'customers',
    title: 'Customers & children',
    subtitle: "Company-wide lookups are admin-only; a caller can always reach their own profile via /me",
    endpoints: [
      {
        id: 'customers.list',
        method: 'GET',
        path: '/customers',
        scope: 'admin',
        summary: 'Filtered, paginated customer list',
        description: "Same filters as the portal's own Customers page.",
        query: [
          { name: 'segment', required: false, desc: 'bronze | silver | gold | platinum' },
          { name: 'minStars', required: false, desc: '0-5' },
          { name: 'tag', required: false, desc: 'Exact tag match.' },
          { name: 'blocked', required: false, desc: 'true' },
          { name: 'ordered', required: false, desc: 'yes | no' },
          { name: 'q', required: false, desc: 'Name, phone, or email.' },
          { name: 'sort', required: false, desc: 'recent (default) | spent | orders | stars' },
          { name: 'page', required: false, desc: 'Default 1.' },
          { name: 'perPage', required: false, desc: 'Default 20, max 100.' },
        ],
        exampleQuery: 'segment=gold&perPage=2',
        exampleResponse: `{
  "count": 142,
  "page": 1,
  "perPage": 2,
  "totalPages": 71,
  "items": [
    {
      "id": "6aa263807a643c6b2d01bee1",
      "firstName": "Nusrat",
      "lastName": "Ahmed",
      "phone": "+8801888326003",
      "email": "",
      "segment": "silver",
      "starRating": 2,
      "tags": ["new"],
      "isBlocked": false,
      "childrenCount": 0,
      "stats": { "totalOrders": 1, "totalSpent": 13330 }
    }
  ]
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'customers.get',
        method: 'GET',
        path: '/customers/:id',
        scope: 'admin',
        summary: 'Full customer record',
        pathParams: [{ name: 'id', desc: 'Customer _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1' },
        exampleResponse: `{
  "id": "6aa263807a643c6b2d01bee1",
  "phone": "+8801888326003",
  "firstName": "Nusrat",
  "lastName": "Ahmed",
  "email": "",
  "children": [],
  "segment": "silver",
  "starRating": 2,
  "isBlocked": false
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Customer not found" }', '']],
      },
      {
        id: 'customers.create',
        method: 'POST',
        path: '/customers',
        scope: 'admin',
        summary: 'Create a customer',
        description: 'phone is required; duplicate phones (any format) are rejected with a 409.',
        body: {
          desc: '',
          example: { phone: '01712345678', firstName: 'Rafi', lastName: 'Islam', email: 'rafi@example.com' },
        },
        exampleResponse: `{ "id": "6aa9...", "phone": "+8801712345678", "firstName": "Rafi", "lastName": "Islam", "segment": "bronze", "starRating": 0 }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['400', '{ "error": "Phone number is required" }', ''], ['409', '{ "error": "Customer with this phone already exists" }', '']],
      },
      {
        id: 'customers.update',
        method: 'PATCH',
        path: '/customers/:id',
        scope: 'admin',
        summary: 'Update a customer',
        pathParams: [{ name: 'id', desc: 'Customer _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1' },
        body: { desc: 'Any subset of email/firstName/lastName/notes/billingAddress/shippingAddress/isBlocked/manualTags/phone.', example: { notes: 'Prefers evening delivery.' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "notes": "Prefers evening delivery." }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Customer not found" }', ''], ['409', '{ "error": "Another customer already uses this phone" }', '']],
      },
      {
        id: 'customers.delete',
        method: 'DELETE',
        path: '/customers/:id',
        scope: 'admin',
        summary: 'Archive (soft-delete) a customer',
        pathParams: [{ name: 'id', desc: 'Customer _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1' },
        exampleResponse: `{ "ok": true, "deleted": true, "by": "agent:admin" }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Customer not found" }', '']],
      },
      {
        id: 'customers.children.add',
        method: 'POST',
        path: '/customers/:id/children',
        scope: 'admin',
        summary: "Add a child to a customer's profile",
        pathParams: [{ name: 'id', desc: 'Customer _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1' },
        body: { desc: 'name is required.', example: { name: 'Ayan', gender: 'Male', dob: '2022-03-01' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [{ "_id": "6aa9...", "name": "Ayan", "gender": "Male", "dob": "2022-03-01T00:00:00.000Z" }] }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Customer not found" }', ''], ['400', '{ "error": "Name is required" }', '']],
      },
      {
        id: 'customers.children.update',
        method: 'PATCH',
        path: '/customers/:id/children/:childId',
        scope: 'admin',
        summary: "Update a customer's child",
        pathParams: [{ name: 'id', desc: 'Customer _id.' }, { name: 'childId', desc: 'Child subdocument _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1', childId: '6aa9...' },
        body: { desc: 'Any subset of name/gender/dob/notes.', example: { notes: 'Loves puzzles.' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [{ "_id": "6aa9...", "notes": "Loves puzzles." }] }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Child not found" }', '']],
      },
      {
        id: 'customers.children.delete',
        method: 'DELETE',
        path: '/customers/:id/children/:childId',
        scope: 'admin',
        summary: "Remove a customer's child",
        pathParams: [{ name: 'id', desc: 'Customer _id.' }, { name: 'childId', desc: 'Child subdocument _id.' }],
        exampleParams: { id: '6aa263807a643c6b2d01bee1', childId: '6aa9...' },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [] }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Child not found" }', '']],
      },
      {
        id: 'customers.me.get',
        method: 'GET',
        path: '/customers/me',
        scope: 'customer',
        summary: "The caller's own profile",
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "phone": "+8801888326003", "firstName": "Nusrat", "lastName": "Ahmed", "children": [] }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR, ['404', '{ "error": "No customer found for that phone number" }', 'From requireAgentApiKey — the phone itself doesn\'t match a customer.']],
      },
      {
        id: 'customers.me.update',
        method: 'PATCH',
        path: '/customers/me',
        scope: 'customer',
        summary: 'Self-edit contact/address details',
        description: 'Never isBlocked or tags — those stay admin-only regardless of what\'s sent.',
        body: { desc: 'Any subset of email/firstName/lastName/notes/billingAddress/shippingAddress/phone.', example: { email: 'nusrat@example.com' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "email": "nusrat@example.com" }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR],
      },
      {
        id: 'customers.me.children.add',
        method: 'POST',
        path: '/customers/me/children',
        scope: 'customer',
        summary: 'Add a child to the caller\'s own profile',
        body: { desc: 'name is required.', example: { name: 'Ayan', gender: 'Male', dob: '2022-03-01' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [{ "_id": "6aa9...", "name": "Ayan" }] }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR, ['400', '{ "error": "Name is required" }', '']],
      },
      {
        id: 'customers.me.children.update',
        method: 'PATCH',
        path: '/customers/me/children/:childId',
        scope: 'customer',
        summary: 'Update the caller\'s own child',
        pathParams: [{ name: 'childId', desc: 'Child subdocument _id.' }],
        exampleParams: { childId: '6aa9...' },
        body: { desc: 'Any subset of name/gender/dob/notes.', example: { notes: 'Loves puzzles.' } },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [{ "_id": "6aa9...", "notes": "Loves puzzles." }] }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR, ['404', '{ "error": "Child not found" }', '']],
      },
      {
        id: 'customers.me.children.delete',
        method: 'DELETE',
        path: '/customers/me/children/:childId',
        scope: 'customer',
        summary: 'Remove the caller\'s own child',
        pathParams: [{ name: 'childId', desc: 'Child subdocument _id.' }],
        exampleParams: { childId: '6aa9...' },
        exampleResponse: `{ "id": "6aa263807a643c6b2d01bee1", "children": [] }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR, ['404', '{ "error": "Child not found" }', '']],
      },
    ],
  },

  {
    key: 'coupons',
    title: 'Coupons',
    subtitle: 'Code lookup works in both scopes; everything else is admin-only',
    endpoints: [
      {
        id: 'coupons.byCode',
        method: 'GET',
        path: '/coupons/code/:code',
        scope: 'both',
        summary: 'Look up a coupon by code',
        description:
          'Admin scope: the raw coupon record. Customer scope: an eligibility check for the CALLER instead of the raw doc — add ?subtotal= for the exact discount amount.',
        pathParams: [{ name: 'code', desc: 'Coupon code (case-insensitive).' }],
        exampleParams: { code: 'WELCOME10' },
        query: [{ name: 'subtotal', required: false, desc: 'Customer scope only — cart subtotal, to compute the discount amount.' }],
        exampleResponse: `{ "code": "WELCOME10", "eligible": true, "reason": "", "warning": null, "discountAmount": 150 }`,
        errors: [...AUTH_ERRORS, ['404', '{ "error": "Coupon not found" }', '']],
      },
      {
        id: 'coupons.list',
        method: 'GET',
        path: '/coupons',
        scope: 'admin',
        summary: 'List coupons',
        query: [
          { name: 'active', required: false, desc: 'true | false' },
          { name: 'page', required: false, desc: 'Default 1.' },
          { name: 'perPage', required: false, desc: 'Default 20, max 100.' },
        ],
        exampleQuery: 'active=true&perPage=2',
        exampleResponse: `{
  "count": 3,
  "page": 1,
  "perPage": 2,
  "totalPages": 2,
  "items": [
    { "id": "6aa9...", "code": "WELCOME10", "type": "percentage", "value": 10, "isActive": true, "computedStatus": "active" }
  ]
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'coupons.create',
        method: 'POST',
        path: '/coupons',
        scope: 'admin',
        summary: 'Create a coupon',
        body: { desc: 'Same fields as the portal\'s coupon editor.', example: { code: 'WELCOME10', type: 'percentage', value: 10 } },
        exampleResponse: `{ "id": "6aa9...", "code": "WELCOME10", "type": "percentage", "value": 10, "isActive": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['400', '{ "error": "A coupon code is required" }', ''], ['409', '{ "error": "Coupon code \\"WELCOME10\\" already exists." }', '']],
      },
      {
        id: 'coupons.update',
        method: 'PATCH',
        path: '/coupons/:id',
        scope: 'admin',
        summary: 'Update a coupon',
        pathParams: [{ name: 'id', desc: 'Coupon _id.' }],
        exampleParams: { id: '6aa9...' },
        body: { desc: 'Full replace of the coupon\'s editable fields (same shape as create).', example: { code: 'WELCOME10', type: 'percentage', value: 15 } },
        exampleResponse: `{ "id": "6aa9...", "code": "WELCOME10", "value": 15 }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Coupon not found" }', ''], ['409', '{ "error": "Coupon code \\"WELCOME10\\" already exists." }', '']],
      },
      {
        id: 'coupons.issue',
        method: 'POST',
        path: '/coupons/issue',
        scope: 'admin',
        summary: 'Issue a personal coupon to a customer',
        description: 'Issues (or reuses) a personal code for that customer from a template coupon — the same resolver the popup lead-capture flow uses.',
        body: { desc: '', example: { customerId: '6aa263807a643c6b2d01bee1', code: 'WELCOME10' } },
        exampleResponse: `{ "code": "WELCOME-AB12CD", "discount": "10%" }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['400', '{ "error": "customerId and code are required" }', ''], ['404', '{ "error": "Customer not found" }', '']],
      },
    ],
  },

  {
    key: 'carts',
    title: 'Carts',
    subtitle: 'Read + archive only — carts are written by the storefront, never here',
    endpoints: [
      {
        id: 'carts.list',
        method: 'GET',
        path: '/carts',
        scope: 'admin',
        summary: 'List carts',
        query: [
          { name: 'status', required: false, desc: 'active | abandoned | ordered' },
          { name: 'identified', required: false, desc: 'true | false' },
          { name: 'q', required: false, desc: 'Name, phone, or email (own or linked customer).' },
          { name: 'page', required: false, desc: 'Default 1.' },
          { name: 'perPage', required: false, desc: 'Default 20, max 100.' },
        ],
        exampleQuery: 'status=abandoned&perPage=2',
        exampleResponse: `{
  "count": 0,
  "page": 1,
  "perPage": 2,
  "totalPages": 1,
  "items": []
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'carts.get',
        method: 'GET',
        path: '/carts/:id',
        scope: 'admin',
        summary: 'Cart detail',
        pathParams: [{ name: 'id', desc: 'Cart _id.' }],
        exampleParams: { id: '6aa9...' },
        exampleResponse: `{ "id": "6aa9...", "status": "active", "subtotal": 3200, "lineCount": 2, "lines": [] }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Cart not found" }', '']],
      },
      {
        id: 'carts.me',
        method: 'GET',
        path: '/carts/me',
        scope: 'customer',
        summary: "The caller's own current cart",
        exampleResponse: `{ "id": "6aa9...", "status": "active", "subtotal": 3200, "lineCount": 2, "lines": [] }`,
        errors: [...AUTH_ERRORS, CUSTOMER_ONLY_ERROR, ['404', '{ "error": "No cart found for this customer" }', '']],
      },
      {
        id: 'carts.archive',
        method: 'POST',
        path: '/carts/:id/archive',
        scope: 'admin',
        summary: 'Archive a cart',
        pathParams: [{ name: 'id', desc: 'Cart _id.' }],
        exampleParams: { id: '6aa9...' },
        exampleResponse: `{ "ok": true, "deleted": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Cart not found" }', '']],
      },
      {
        id: 'carts.restore',
        method: 'POST',
        path: '/carts/:id/restore',
        scope: 'admin',
        summary: 'Restore an archived cart',
        pathParams: [{ name: 'id', desc: 'Cart _id.' }],
        exampleParams: { id: '6aa9...' },
        exampleResponse: `{ "ok": true, "restored": true }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR, ['404', '{ "error": "Cart not found" }', '']],
      },
    ],
  },

  {
    key: 'dashboard',
    title: 'Dashboard & finance',
    subtitle: 'Admin scope only, always',
    endpoints: [
      {
        id: 'dashboard.get',
        method: 'GET',
        path: '/dashboard',
        scope: 'admin',
        summary: 'Sales/order analytics',
        query: [
          { name: 'startDate', required: false, desc: 'YYYY-MM-DD' },
          { name: 'endDate', required: false, desc: 'YYYY-MM-DD' },
        ],
        exampleResponse: `{
  "range": { "startDate": null, "endDate": null },
  "totals": { "orders": 142, "revenue": 981414, "productCost": 546866, "deliveryCost": 28500, "profit": 406048 }
}`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'finance.capital',
        method: 'GET',
        path: '/finance/capital',
        scope: 'admin',
        summary: 'Capital ledger entries',
        query: [
          { name: 'fromDate', required: false, desc: 'YYYY-MM-DD' },
          { name: 'toDate', required: false, desc: 'YYYY-MM-DD' },
          { name: 'type', required: false, desc: 'Ledger entry type.' },
        ],
        exampleResponse: `{ "count": 4, "items": [{ "type": "investment", "amount": 500000, "effectiveAt": "2026-01-01" }] }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'finance.balance',
        method: 'GET',
        path: '/finance/balance',
        scope: 'admin',
        summary: 'Current capital ledger balance',
        exampleResponse: `{ "balance": 0, "totals": { "paidUp": 0, "investments": 0, "purchases": 0, "refunds": 0, "adjustments": 0, "directSales": 0 }, "count": 0 }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
      {
        id: 'finance.businessValue',
        method: 'GET',
        path: '/finance/business-value',
        scope: 'admin',
        summary: 'Net business value',
        description: 'Capital + inventory-at-cost + in-transit stock, net of manual expenses.',
        query: [
          { name: 'startDate', required: false, desc: 'YYYY-MM-DD' },
          { name: 'endDate', required: false, desc: 'YYYY-MM-DD' },
        ],
        exampleResponse: `{ "netBusinessValue": 1250000, "inventoryValue": 300000, "capitalBalance": 950000 }`,
        errors: [...AUTH_ERRORS, ADMIN_ONLY_ERROR],
      },
    ],
  },
];

// Flat list — handy for search/filter across every group without nesting.
export function flattenAgentEndpoints() {
  return AGENT_API_GROUPS.flatMap((g) =>
    g.endpoints.map((e) => ({ ...e, groupKey: g.key, groupTitle: g.title })),
  );
}

export function resolveEndpointPath(endpoint) {
  let p = endpoint.path;
  const params = endpoint.exampleParams || {};
  for (const [k, v] of Object.entries(params)) {
    p = p.replace(`:${k}`, encodeURIComponent(v));
  }
  return p;
}

// A ready-to-paste curl command for one endpoint, using its exampleParams/
// exampleQuery/body — the same example data the Postman export and the
// detail view's response sample are built from, so all three always agree.
export function buildExampleCurl(agentBase, endpoint) {
  const path = resolveEndpointPath(endpoint);
  const query = endpoint.exampleQuery ? `?${endpoint.exampleQuery}` : '';
  const lines = [];
  const methodFlag = endpoint.method !== 'GET' ? ` -X ${endpoint.method}` : '';
  lines.push(`curl${methodFlag} "${agentBase}${path}${query}" \\`);
  lines.push(`  -H "X-Agent-Api-Key: <your key>"${endpoint.scope === 'customer' || endpoint.body ? ' \\' : ''}`);
  if (endpoint.scope === 'customer') {
    lines.push(`  -H "X-Agent-Scope: customer" \\`);
    lines.push(`  -H "X-Agent-Customer-Phone: 01712345678"${endpoint.body ? ' \\' : ''}`);
  }
  if (endpoint.body) {
    lines.push(`  -H "Content-Type: application/json" \\`);
    lines.push(`  -d '${JSON.stringify(endpoint.body.example)}'`);
  }
  return lines.join('\n');
}

// Builds a Postman Collection v2.1 document covering every documented
// endpoint, grouped into folders matching the page's own resource
// grouping. Uses {{baseUrl}} / {{apiKey}} collection variables so the
// user fills them in once in Postman instead of editing every request.
// Scope headers are included but DISABLED by default (Postman lets you
// tick them on) since most calls are admin-scope.
export function buildAgentPostmanCollection({ agentBase, companySlug }) {
  const folders = AGENT_API_GROUPS.map((group) => ({
    name: group.title,
    description: group.subtitle,
    item: group.endpoints.map((ep) => {
      const path = resolveEndpointPath(ep);
      const query = ep.exampleQuery
        ? ep.exampleQuery.split('&').map((pair) => {
            const [key, value = ''] = pair.split('=');
            return { key, value: decodeURIComponent(value) };
          })
        : [];
      const raw =
        '{{baseUrl}}' + path + (query.length ? '?' + query.map((q) => `${q.key}=${q.value}`).join('&') : '');

      const header = [{ key: 'X-Agent-Api-Key', value: '{{apiKey}}', type: 'text' }];
      header.push({
        key: 'X-Agent-Scope',
        value: ep.scope === 'customer' ? 'customer' : 'admin',
        type: 'text',
        disabled: ep.scope !== 'customer',
      });
      header.push({
        key: 'X-Agent-Customer-Phone',
        value: '{{customerPhone}}',
        type: 'text',
        disabled: ep.scope !== 'customer',
      });
      if (ep.body) header.push({ key: 'Content-Type', value: 'application/json', type: 'text' });

      const request = {
        method: ep.method,
        header,
        url: { raw, query },
        description: ep.description || ep.summary,
      };
      if (ep.body) {
        request.body = {
          mode: 'raw',
          raw: JSON.stringify(ep.body.example, null, 2),
          options: { raw: { language: 'json' } },
        };
      }

      return { name: `${ep.summary} — ${ep.method} ${ep.path}`, request };
    }),
  }));

  return {
    info: {
      name: `BrainyBox Agent API${companySlug ? ` — ${companySlug}` : ''}`,
      description:
        'Every documented /api/agent/* endpoint. Set the collection variables baseUrl and apiKey before sending requests. For customer-scoped requests, enable the X-Agent-Scope / X-Agent-Customer-Phone headers on that request and set the customerPhone variable.',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: [
      { key: 'baseUrl', value: agentBase || 'http://localhost:4000/api/agent' },
      { key: 'apiKey', value: '<your key>' },
      { key: 'customerPhone', value: '01712345678' },
    ],
    item: folders,
  };
}
