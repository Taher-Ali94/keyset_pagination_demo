# Product Browse Backend API

## 1. Project Overview

A Node.js + Express backend for browsing a large product catalog (\~200,000 products) in **newest-first** order, with optional category filtering and cursor-based pagination that stays correct and fast even while products are being added or updated concurrently.

The feed is ordered by `created_at DESC, id DESC` (the `id` is a deterministic tie-breaker for rows that share the same timestamp).

---

## 2. Tech Stack

* **Language / Runtime:** JavaScript (ES Modules), Node.js
* **Framework:** Express
* **Database:** PostgreSQL (Neon)
* **DB Driver:**`pg`
* **Config:**`dotenv`
* **CORS:**`cors`

---

## 3. Setup Instructions

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# then fill in:
#   DATABASE_URL=postgresql://<user>:<password>@<host>/<db>?sslmode=require
#   PORT=3000
#   SEED_COUNT=200000        (optional, defaults in seed.js)
#   SEED_BATCH_SIZE=2000     (optional, defaults in seed.js)

# 3. Seed the database
npm run seed
# This runs schema.sql, truncates products, generates + bulk-inserts rows,
# then runs indexes.sql. You do NOT need to run schema.sql/indexes.sql
# manually if you run this.

# 4. Start the server
npm start
```

* **Local base URL:**`http://localhost:3000`
* **API prefix:**`http://localhost:3000/api`

---

## 4. API Reference

All endpoints are mounted under `/api`. This section is written to be sufficient on its own for building a complete frontend against this API — every field, type, and status code below reflects the actual response shape.

**Standard error shape:**

```json
{ "error": "Some error message" }
```

### 4.1 List Products

`GET /api/products`

Returns products newest-first, with optional category filter and cursor pagination.

**Query parameters**


| Name              | Type                   | Required | Default | Notes                                                                        |
| ----------------- | ---------------------- | -------- | ------- | ---------------------------------------------------------------------------- |
| `category`        | string                 | No       | none    | Must exactly match a value from`GET /api/categories`. Invalid value →`400`. |
| `cursorId`        | string (numeric)       | No       | none    | Last seen product's`id`. Must be provided together with`cursorCreatedAt`.    |
| `cursorCreatedAt` | string (ISO timestamp) | No       | none    | Last seen product's`created_at`. Must be provided together with`cursorId`.   |
| `limit`           | string (numeric)       | No       | `20`    | Capped at`100`server-side.                                                   |

> **Cursor pair rule:**`cursorId` and `cursorCreatedAt` must both be present or both absent. Providing only one → `400`.

**Success response — `200`**

```json
{
  "data": [
    {
      "id": "200000",
      "name": "Premium Speaker Series X",
      "category": "Electronics",
      "price": "499.99",
      "created_at": "2026-06-20T10:15:30.123Z",
      "updated_at": "2026-06-20T10:15:30.123Z"
    }
  ],
  "nextCursor": {
    "createdAt": "2026-06-20T10:10:12.450Z",
    "id": 199999
  },
  "hasMore": true
}
```

> ⚠️ **Known bug, not a design choice:** the server currently fetches `limit + 1` rows internally to compute `hasMore`, but does not trim the extra row before responding. When `hasMore: true`, `data` may currently contain **`limit + 1` items**, not `limit`. Until this is fixed server-side, a defensive frontend should treat `data` as "up to `limit + 1` items" rather than assuming exactly `limit`.

**Error responses**


| Status | Body                                                                         | Cause                                                                                                    |
| ------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `400`  | `{ "error": "Invalid category" }`                                            | `category`not in the known list                                                                          |
| `400`  | `{ "error": "Both cursorCreatedAt and cursorId must be provided together" }` | Only one cursor field given                                                                              |
| `500`  | `{ "error": "Internal server error" }`                                       | Unexpected DB/server error, including malformed cursor values that fail to parse (see Known Limitations) |

**Frontend usage**

1. First load: call with no cursor params.
2. Store `nextCursor.id` and `nextCursor.createdAt` from the response.
3. To load the next page, pass both back as `cursorId` and `cursorCreatedAt`.
4. Stop fetching when `hasMore` is `false`.
5. Defensively stop paginating if a "next page" request ever returns an empty `data` array, even if `hasMore` previously said `true`.

---

### 4.2 Get Product by ID

`GET /api/products/:id`


| Param | Type                  | Required |
| ----- | --------------------- | -------- |
| `id`  | numeric string (path) | Yes      |

**Success — `200`**

```json
{
  "id": "12345",
  "name": "Modern Desk Core",
  "category": "Office",
  "price": "199.99",
  "created_at": "2025-11-02T09:31:44.221Z",
  "updated_at": "2025-11-02T09:31:44.221Z"
}
```


| Status | Body                                   |
| ------ | -------------------------------------- |
| `404`  | `{ "error": "Product not found" }`     |
| `500`  | `{ "error": "Internal server error" }` |

**Frontend usage:** product detail view/modal. On `404`, show "this product may have been removed" rather than a generic error.

---

### 4.3 Create Product

`POST /api/products`

`id`, `created_at`, and `updated_at` are always set by the database — never accept these from the client.

**Request body**


| Field      | Type   | Required | Validation                                   |
| ---------- | ------ | -------- | -------------------------------------------- |
| `name`     | string | Yes      | non-empty                                    |
| `category` | string | Yes      | must match a value from`GET /api/categories` |
| `price`    | number | Yes      | numeric,`>= 0`                               |

```json
{ "name": "Ultra Monitor Nova", "category": "Electronics", "price": 299.99 }
```

**Success — `201`**

```json
{
  "id": "200001",
  "name": "Ultra Monitor Nova",
  "category": "Electronics",
  "price": "299.99",
  "created_at": "2026-06-23T10:01:22.345Z",
  "updated_at": "2026-06-23T10:01:22.345Z"
}
```


| Status | Body                                                 |
| ------ | ---------------------------------------------------- |
| `400`  | `{ "error": "Missing required fields" }`             |
| `400`  | `{ "error": "Price must be a non-negative number" }` |
| `400`  | `{ "error": "Invalid category" }`                    |
| `500`  | `{ "error": "Internal server error" }`               |

**Frontend usage:** on `201`, prepend the new product to the local list only if it matches the currently active category filter (or none is set).

---

### 4.4 Update Product (partial)

`PUT /api/products/:id`

Only provided fields are changed (`COALESCE`-based partial update). `id` and `created_at` can never be changed by the client. `updated_at` is always set to `now()` on a successful update.

**Request body** (all optional individually, but at least one required)


| Field      | Type   | Validation                                 |
| ---------- | ------ | ------------------------------------------ |
| `name`     | string | non-empty if provided                      |
| `category` | string | must match`GET /api/categories`if provided |
| `price`    | number | `>= 0`if provided                          |

```json
{ "price": 149.99 }
```

**Success — `200`**

```json
{
  "id": "12345",
  "name": "Modern Desk Core",
  "category": "Office",
  "price": "149.99",
  "created_at": "2025-11-02T09:31:44.221Z",
  "updated_at": "2026-06-23T11:07:10.501Z"
}
```


| Status | Body                                                                                    |
| ------ | --------------------------------------------------------------------------------------- |
| `400`  | `{ "error": "At least one field (name, category, price) must be provided for update" }` |
| `400`  | `{ "error": "Price must be a non-negative number" }`                                    |
| `400`  | `{ "error": "Invalid category" }`                                                       |
| `404`  | `{ "error": "Product not found" }`                                                      |
| `500`  | `{ "error": "Internal server error" }`                                                  |

**Frontend usage:** send only the fields the user actually changed. On success, patch local state with the returned object rather than refetching.

---

### 4.5 Delete Product

`DELETE /api/products/:id`


| Status | Body                                   |
| ------ | -------------------------------------- |
| `204`  | empty                                  |
| `404`  | `{ "error": "Product not found" }`     |
| `500`  | `{ "error": "Internal server error" }` |

**Frontend usage:** confirm before calling. On `204`, remove the item from local state directly — no need to refetch the list. If on a detail page, navigate back to the list after deletion.

---

### 4.6 Get Categories

`GET /api/categories`

Returns a fixed list defined in code — does not query the products table.

**Success — `200`**

```json
{
  "data": [
    "Electronics", "Home", "Kitchen", "Books", "Clothing", "Beauty",
    "Sports", "Toys", "Automotive", "Garden", "Health", "Office"
  ]
}
```

**Frontend usage:** fetch once on app/list mount, use these exact strings for the filter control and for create/edit form options.

---

### 4.7 Type Reference

```ts
export interface Product {
  id: string;          // BIGSERIAL returns as string via pg
  name: string;
  category: string;
  price: string;        // NUMERIC(10,2) returns as string via pg
  created_at: string;   // ISO timestamp
  updated_at: string;   // ISO timestamp
}

export interface Cursor {
  id: number;
  createdAt: string;
}

export interface ProductListResponse {
  data: Product[];       // see note in 4.1 re: possible off-by-one length
  nextCursor: Cursor | null;
  hasMore: boolean;
}

export interface ApiError {
  error: string;
}
```

> Note for frontend code: `id` and `price` come back as **strings**, not numbers, because of how `pg` serializes `BIGSERIAL`/`NUMERIC`. Cast explicitly (`Number(product.price)`) before doing math or formatting.

---

## 5. Pagination Approach

This API uses **keyset (cursor-based) pagination**, not page-number/offset pagination.

* `LIMIT ... OFFSET ...` means "skip N rows." Under concurrent inserts or deletes, row positions shift — causing a browsing user to see duplicates or miss rows entirely. It also gets slower the deeper a user pages, since the database has to scan and discard every skipped row.
* Keyset pagination instead anchors each request to a specific row boundary — here, the `(created_at, id)` of the last row the client saw — and asks for "rows older than this." That stays correct under concurrent writes (new rows simply can't land "before" a cursor that already points past them) and stays fast at any depth with the right index.

**Frontend rule:** there are no page numbers in this API. Use `nextCursor` + `hasMore` only. Do not attempt to construct a "page 37" request.

---

## 6. Suggested Frontend Behavior (build spec)

1. Product grid/list, newest-first.
2. Category filter sourced from `GET /api/categories`.
3. Pagination via `cursorId` + `cursorCreatedAt` + `hasMore` — never page numbers.
4. Product detail view via `GET /api/products/:id`.
5. Create form (`POST /api/products`) with client-side validation mirroring server rules (required fields, non-negative price, valid category).
6. Edit form/inline-edit (`PUT /api/products/:id`) sending only changed fields.
7. Delete action with a confirmation step.
8. Loading and error states for every request, rendering the `error` field from failed responses.
9. Defensive empty-page handling per section 4.1.

---

## 7. Testing

<!-- TODO: replace this section with your actual test script details --> A pagination-stability test should verify the core guarantee: no duplicate or missing product ids across pages while products are being inserted or updated mid-browse. If you have a script for this (e.g. `scripts/test-pagination.js`), document here:

* how to run it
* what it does (fetch page → insert/update rows → fetch next page → assert no overlap, no gaps)
* a sample of its output

If no script currently exists, the manual procedure is:

1. Start the server and load page 1 with a small `limit` (e.g. 10).
2. While "browsing," create and update products via `POST`/`PUT`.
3. Fetch subsequent pages using `nextCursor`.
4. Confirm no id appears twice across the accumulated pages, and that newly created products only ever appear at the top of a fresh load — never spliced into pages already fetched.

---

## 8. Known Bugs (not design choices — should be fixed)

1. **`hasMore` over-fetch is untrimmed.** The server fetches `limit + 1` rows to compute `hasMore` correctly, but never slices the extra row off before responding — so `data` can be `limit + 1` items long. Fix: `const hasMore = rows.length > limit; const data = hasMore ? rows.slice(0, limit) : rows;`
2. **Shutdown closes the wrong object.**`app.close(...)` is called on the Express app instance, which has no `close` method — it should be called on the HTTP server object returned by `app.listen()`, e.g.:
   ```js
   const server = app.listen(PORT, ...);// later: server.close(...)
   ```

## 9. Known Limitations (intentional scope decisions)

1. **Cursor values aren't validated before hitting the database.** An invalid `cursorId`/`cursorCreatedAt` can currently cause a `500` from a failed Postgres type cast, instead of a clean `400`. The fix is to parse and validate both as a proper integer/date in the controller before the query runs.
2. **No authentication/authorization** — all CRUD endpoints are open.
3. **No rate limiting or abuse protection.**
4. **No schema validation library** (e.g. Zod/Joi) — validation is manual.
5. **Fixed category list in code**, not dynamically managed via DB or admin UI.
6. **`SELECT *` on the list endpoint** rather than explicit column selection.

---

## 10. Design Decisions


| Decision                              | Reason                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `BIGSERIAL`id over UUID               | Simple, compact, index-friendly, and gives a deterministic tie-breaker for ordering                         |
| Composite`(created_at, id)`cursor     | `created_at`alone isn't guaranteed unique at scale;`id`makes ordering fully deterministic on ties           |
| Fixed category list in code           | Avoids a`SELECT DISTINCT category`scan over 200k rows on every filter-options request                       |
| Indexes built after seeding           | Maintaining an index during 200k individual inserts is slower than building it once over the finished table |
| `ORDER BY created_at DESC, id DESC`   | Immutable creation order plus a deterministic tie-break, so pagination position never depends on row count  |
| Keyset pagination over offset         | Stays correct under concurrent writes and stays fast regardless of how deep a user pages                    |
| `updated_at`excluded from sort/cursor | Edits must never move a row's position in the feed — only`created_at`/`id`determine position               |
| Connection pooling via`pg.Pool`       | Reuses connections efficiently against Neon rather than opening one per request                             |
