<<<<<<< HEAD
# StockLock Hub — High-Concurrency Inventory Reservation System

StockLock Hub is a production-ready Inventory Reservation and Logistics Management dashboard built with **Next.js 15+ App Router**, **TypeScript**, **Prisma ORM**, **Tailwind CSS**, and **PostgreSQL**. 

The core mission of this application is solving the hard problem of **high-concurrency inventory security**. If two users simultaneously attempt to reserve the last remaining unit of a SKU, exactly **ONE** request succeeds (gaining a temporary transaction lock), and the other request immediately receives an HTTP **409 Conflict** error with zero chance of overselling or inventory corruption.

---

## 🚀 Key Functional Features

- **Real-Time Warehouse Ledger**: Live product catalog outlining exact stock distributions across multiple warehouses (total vs. reserved vs. currently available units).
- **Interactive Hold Workspace**: Locks selected assets in real time inside a sleek checkout workspace featuring high-precision **circular countdown clocks**.
- **Idempotency Testing Playground**: Real-time integration of `Idempotency-Key` headers so developers can visually verify that retrying lost connections never repeats side-effects or issues extra locks.
- **SQL-Level Transactions**: Concurrency-safe backend routines implementing atomic DB locks.
- **Dynamic Telemetry Console**: Interactive on-screen system terminal showing ongoing HTTP responses (`201 Created`, `409 Conflict`, `410 Gone`), payload diagnostics, and timestamp logs in real-time.

---

## 🛠️ Architecture & Core Strategies

### 1. Concurrency Control (Preventing Overselling)
We guarantee absolute concurrency security under high workloads by applying **Atomic DB Updates checking conditional states** inside a Prisma database transaction context. 

When a lock is requested:
```sql
UPDATE "Inventory"
SET "reservedUnits" = "reservedUnits" + ?
WHERE "productId" = ?
  AND "warehouseId" = ?
  AND "totalUnits" - "reservedUnits" >= ?;
```
1. Under PostgreSQL, this query executes in a serialized queue per row.
2. The Database evaluates the `WHERE` constraint atomically. If `totalUnits - reservedUnits >= quantity` is true, the write succeeds, incrementing `reservedUnits` in-place, and returns an affected row count of `1`.
3. If concurrent requests compete for the last unit, only the first request updates the row. The second request matches `0` rows because the condition `totalUnits - reservedUnits >= quantity` is no longer met.
4. If the affected row count is `0`, our transaction immediately throws an `Insufficient stock` error, which triggers an automatic transaction rollback and returns an **HTTP 409 Conflict** to the client.

### 2. Auto-Expiry System (Garbage Collection)
To ensure expired reservations do not permanently leak reserved inventory, a **Dual-Cleanup Protocol** is implemented:
* **Lazy Verification (Default)**: Every primary read/write operation (e.g. loading products or creating/confirming holds) silently checks for and settles expired pending reservations (`expiresAt < NOW()`). If expired, it atomically decrements `reservedUnits` and transitions the status to `"released"`. This ensures zero background thread overhead and scales perfectly.
* **Vercel Cron / Worker Endpoint**: For background safety, we support a dedicated `/api/cleanup` route triggerable via external cron setups (e.g., Vercel Cron or standard Scheduled Tasks) to actively prune orphan reservations on schedules.

### 3. Full Idempotency Implementation
Both the reservation creation and confirmation endpoints recognize the custom `Idempotency-Key` header:
- On creation, we check for an existing reservation record sharing the same `idempotencyKey`. If found, we return the cached reservation record with HTTP 201 immediately **without** incrementing reserved units twice or repeating side-effects.

### 4. Zero-Setup Polyfilled Fallback
To provide a smooth out-of-the-box review experience in the development sandbox, the app includes a **Polymorphic Database Router**:
* **Connection-Aware Routing**: The app checks the environment for `DATABASE_URL`. If present, it maps all traffic to your real PostgreSQL server via Prisma.
* **Thread-Safe Memory Fallback**: If the database URL is absent, the system routes queries to an inline database engine (`localDbEngine.ts`) powered by an asynchronous exclusive lock **Mutex**. This ensures that even when running locally without a cloud database, concurrency is enforced perfectly and operates flawlessly without crashing.

---

## ⚙️ Environment Variables

Prepare a `.env` file in the root directory:

```env
# GEMINI_API_KEY: Optional. Automatically injected if AI hooks are requested.
GEMINI_API_KEY="YOUR_KEY_HERE"

# DATABASE_URL: Connect to Neon / Supabase PostgreSQL.
# If omitted, the applet falls back to the concurrency-safe Local Engine!
DATABASE_URL="postgresql://user:password@host:port/dbname?sslmode=require"

# APP_URL: Production origin URL (Vercel deployment URL)
APP_URL="https://your-applet.vercel.app"
```

---

## 📦 Local Setup & Execution

### 1. Install Dependencies
```bash
npm install
```

### 2. Prepare Database Schema (Optional - Postgres)
If connecting to PostgreSQL, sync your datasource with Prisma and generate Client types:
```bash
npx prisma db push
npx prisma generate
```

### 3. Seed Database (Optional - Postgres)
Populate your database instance with products, warehouses, and low-inventory check quantities:
```bash
npx prisma db seed
```

### 4. Start Development Server
```bash
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 📈 Database Schema Structure

```mermaid
erDiagram
    Product ||--o{ Inventory : distributes
    Warehouse ||--o{ Inventory : houses
    Product ||--o{ Reservation : secures
    Warehouse ||--o{ Reservation : reserves

    Product {
        string id PK
        string name
        string sku UK
        string description
        datetime createdAt
    }

    Warehouse {
        string id PK
        string name
        string location
        datetime createdAt
    }

    Inventory {
        string id PK
        string productId FK
        string warehouseId FK
        int totalUnits
        int reservedUnits
        datetime updatedAt
    }

    Reservation {
        string id PK
        string productId FK
         string warehouseId FK
        int quantity
        enum status
        datetime expiresAt
        string idempotencyKey UK
        datetime createdAt
    }
```

---

## 🛡️ Production Deployment Guide

### Vercel Integration
1. Import your repository into Vercel.
2. Paste the `DATABASE_URL` (from Supabase or Neon) into Vercel's Environment Variables panel.
3. Add a build override or verify custom build phases: Vercel detects Next.js out of the box. Vercel automatically runs `prisma generate` during build as long as Prisma is declared in package.s scripts.
4. **Setup Active Expiry Cron (Optional)**:
   Add a `vercel.json` to trigger scheduled updates:
   ```json
   {
     "crons": [
       {
         "path": "/api/cleanup",
         "schedule": "* * * * *"
       }
     ]
   }
   ```

---

## 🛠️ Trade-Offs & Future Enhancements

1. **Redis Locking vs PostgreSQL State Locks**: For ultra-massive scale (millions of requests per second), raw PostgreSQL record locking can accumulate queue lag. Utilizing a distributed lock manager like Redis (Upstash) to validate stock availability before writing to PostgreSQL is the preferred path for extreme traffic. We kept it SQL-native to keep operational costs low and transactions single-source-authoritative.
2. **WebSocket Real-Time Sync**: In this iteration, stock nodes are updated dynamically during user checkout actions or when the user manually clicks "Poll status". In an enterprise setup, integrating WebSockets or Server-Sent Events (SSE) would stream inventory level updates to browsing operators the split-second a competitor locks stock, avoiding 409 collisions entirely.
=======
# allo_health
>>>>>>> 80c216caec838388463c1a3f23c9074c12273b99
