import fs from 'fs';
import path from 'path';

// Define DB structures identical to Prisma schemas
export interface LocalProduct {
  id: string;
  name: string;
  sku: string;
  description: string;
  createdAt: string;
}

export interface LocalWarehouse {
  id: string;
  name: string;
  location: string;
  createdAt: string;
}

export interface LocalInventory {
  id: string;
  productId: string;
  warehouseId: string;
  totalUnits: number;
  reservedUnits: number;
  createdAt: string;
  updatedAt: string;
}

export type LocalReservationStatus = 'pending' | 'confirmed' | 'released';

export interface LocalReservation {
  id: string;
  productId: string;
  warehouseId: string;
  quantity: number;
  status: LocalReservationStatus;
  expiresAt: string;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LocalDBData {
  products: LocalProduct[];
  warehouses: LocalWarehouse[];
  inventory: LocalInventory[];
  reservations: LocalReservation[];
}

// Thread-safe Async Mutex to prevent file-write interleaving on concurrency
class Mutex {
  private queue: (() => void)[] = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }
    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        resolve(() => this.release());
      });
    });
  }

  private release() {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) {
        next();
      }
    } else {
      this.locked = false;
    }
  }
}

const mutex = new Mutex();
const DB_FILE = path.join(process.cwd(), 'database_local.json');

// Base seed data matching Prisma seed script
const SEED_PRODUCTS = [
  {
    id: 'p-1',
    name: 'iPhone 15 Pro',
    sku: 'IPH15PRO',
    description: 'Titanium design, A17 Pro chip, customizable Action button, and a powerful 3x Telephoto camera.',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'p-2',
    name: 'MacBook Pro 14"',
    sku: 'MBP14M3',
    description: 'Apple M3 Pro chip, 14.2-inch Liquid Retina XDR display, 18GB unified memory, 512GB SSD.',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'p-3',
    name: 'iPad Pro 11"',
    sku: 'IPADPRO11',
    description: 'M4 chip, Ultra Retina XDR display, superfast Wi-Fi 6E, and support for Apple Pencil Pro.',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'p-4',
    name: 'AirPods Pro (2nd Gen)',
    sku: 'AIRPODSPRO2',
    description: 'Active Noise Cancellation, Transparency mode, Adaptive Audio, and MagSafe Charging Case (USB-C).',
    createdAt: new Date().toISOString(),
  },
];

const SEED_WAREHOUSES = [
  { id: 'w-1', name: 'Mumbai Logistics Center', location: 'Mumbai, India', createdAt: new Date().toISOString() },
  { id: 'w-2', name: 'Bengaluru Tech Hub', location: 'Bengaluru, India', createdAt: new Date().toISOString() },
  { id: 'w-3', name: 'Delhi NCR Fulfillment', location: 'Delhi, India', createdAt: new Date().toISOString() },
];

const SEED_INVENTORIES = [
  // iPhone 15 Pro
  { id: 'i-1', productId: 'p-1', warehouseId: 'w-1', totalUnits: 10, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-2', productId: 'p-1', warehouseId: 'w-2', totalUnits: 5, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-3', productId: 'p-1', warehouseId: 'w-3', totalUnits: 2, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, // Low stock check

  // MacBook Pro
  { id: 'i-4', productId: 'p-2', warehouseId: 'w-1', totalUnits: 0, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, // Out of stock
  { id: 'i-5', productId: 'p-2', warehouseId: 'w-2', totalUnits: 8, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-6', productId: 'p-2', warehouseId: 'w-3', totalUnits: 4, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },

  // iPad Pro
  { id: 'i-7', productId: 'p-3', warehouseId: 'w-1', totalUnits: 12, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-8', productId: 'p-3', warehouseId: 'w-2', totalUnits: 15, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-9', productId: 'p-3', warehouseId: 'w-3', totalUnits: 0, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, // Out of stock

  // AirPods Pro
  { id: 'i-10', productId: 'p-4', warehouseId: 'w-1', totalUnits: 40, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-11', productId: 'p-4', warehouseId: 'w-2', totalUnits: 50, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'i-12', productId: 'p-4', warehouseId: 'w-3', totalUnits: 35, reservedUnits: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
];

function readDBDirect(): LocalDBData {
  if (!fs.existsSync(DB_FILE)) {
    const data: LocalDBData = {
      products: SEED_PRODUCTS,
      warehouses: SEED_WAREHOUSES,
      inventory: SEED_INVENTORIES,
      reservations: [],
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return data;
  }
  try {
    const content = fs.readFileSync(DB_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    // If corruption, reset
    const data: LocalDBData = {
      products: SEED_PRODUCTS,
      warehouses: SEED_WAREHOUSES,
      inventory: SEED_INVENTORIES,
      reservations: [],
    };
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
    return data;
  }
}

function writeDBDirect(data: LocalDBData) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

// Dynamic lazy expiry handler
function runLazyCleanup(data: LocalDBData): boolean {
  const now = new Date();
  let modified = false;

  data.reservations.forEach((res) => {
    if (res.status === 'pending' && new Date(res.expiresAt) < now) {
      res.status = 'released';
      res.updatedAt = now.toISOString();
      modified = true;

      // Return stock back to inventory
      const inv = data.inventory.find(
        (i) => i.productId === res.productId && i.warehouseId === res.warehouseId
      );
      if (inv) {
        inv.reservedUnits = Math.max(0, inv.reservedUnits - res.quantity);
        inv.updatedAt = now.toISOString();
      }
    }
  });

  return modified;
}

export const localDb = {
  async getProducts() {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      const modified = runLazyCleanup(data);
      if (modified) {
        writeDBDirect(data);
      }
      return data;
    } finally {
      release();
    }
  },

  async getWarehouses() {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      return data.warehouses;
    } finally {
      release();
    }
  },

  async createReservation(params: {
    productId: string;
    warehouseId: string;
    quantity: number;
    idempotencyKey?: string | null;
    durationSeconds?: number;
  }) {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      runLazyCleanup(data); // ensure fresh limits

      const now = new Date();
      const expiry = new Date(now.getTime() + (params.durationSeconds || 60) * 1000);

      // Check Idempotency
      if (params.idempotencyKey) {
        const existing = data.reservations.find(
          (r) => r.idempotencyKey === params.idempotencyKey
        );
        if (existing) {
          return { reservation: existing, duplicated: true };
        }
      }

      // Check current stock availability
      const inv = data.inventory.find(
        (i) => i.productId === params.productId && i.warehouseId === params.warehouseId
      );

      if (!inv) {
        throw new Error('No inventory record found for this product/warehouse combination');
      }

      const available = inv.totalUnits - inv.reservedUnits;
      if (available < params.quantity) {
        const error = new Error('Insufficient available stock');
        (error as any).code = 'CONFLICT';
        throw error;
      }

      // Concurrency check passed! Secure the stock
      inv.reservedUnits += params.quantity;
      inv.updatedAt = now.toISOString();

      const reservation: LocalReservation = {
        id: 'res-' + Math.random().toString(36).substr(2, 9),
        productId: params.productId,
        warehouseId: params.warehouseId,
        quantity: params.quantity,
        status: 'pending',
        expiresAt: expiry.toISOString(),
        idempotencyKey: params.idempotencyKey || null,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };

      data.reservations.push(reservation);
      writeDBDirect(data);

      return { reservation, duplicated: false };
    } finally {
      release();
    }
  },

  async confirmReservation(id: string, idempotencyKey?: string | null) {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      runLazyCleanup(data);

      const now = new Date();

      const res = data.reservations.find((r) => r.id === id);
      if (!res) {
        throw new Error('Reservation not found');
      }

      // If already confirmed, idempotent ok
      if (res.status === 'confirmed') {
        return res;
      }

      if (res.status === 'released' || new Date(res.expiresAt) < now) {
        // Safe check
        if (res.status === 'pending') {
          res.status = 'released';
          // Return inventory
          const inv = data.inventory.find(
            (i) => i.productId === res.productId && i.warehouseId === res.warehouseId
          );
          if (inv) {
            inv.reservedUnits = Math.max(0, inv.reservedUnits - res.quantity);
            inv.updatedAt = now.toISOString();
          }
        }
        res.updatedAt = now.toISOString();
        writeDBDirect(data);

        const error = new Error('Reservation has expired and been released');
        (error as any).code = 'GONE';
        throw error;
      }

      // Confirm success!
      res.status = 'confirmed';
      res.updatedAt = now.toISOString();

      // Ensure stock units are adjusted (totalUnits decreases, reservedUnits decreases)
      const inv = data.inventory.find(
        (i) => i.productId === res.productId && i.warehouseId === res.warehouseId
      );
      if (inv) {
        inv.totalUnits = Math.max(0, inv.totalUnits - res.quantity);
        inv.reservedUnits = Math.max(0, inv.reservedUnits - res.quantity);
        inv.updatedAt = now.toISOString();
      }

      writeDBDirect(data);
      return res;
    } finally {
      release();
    }
  },

  async releaseReservation(id: string) {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      const now = new Date();

      const res = data.reservations.find((r) => r.id === id);
      if (!res) {
        throw new Error('Reservation not found');
      }

      if (res.status === 'pending') {
        res.status = 'released';
        res.updatedAt = now.toISOString();

        // Give stock back
        const inv = data.inventory.find(
          (i) => i.productId === res.productId && i.warehouseId === res.warehouseId
        );
        if (inv) {
          inv.reservedUnits = Math.max(0, inv.reservedUnits - res.quantity);
          inv.updatedAt = now.toISOString();
        }

        writeDBDirect(data);
      }

      return res;
    } finally {
      release();
    }
  },

  async forceCleanupExpired() {
    const release = await mutex.acquire();
    try {
      const data = readDBDirect();
      const modified = runLazyCleanup(data);
      if (modified) {
        writeDBDirect(data);
      }
      return modified;
    } finally {
      release();
    }
  },
};
