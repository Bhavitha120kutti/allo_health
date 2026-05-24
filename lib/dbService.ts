import { prisma } from './prisma';
import { localDb } from './localDbEngine';

// Common DB interface definitions
export interface ProductWithStock {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  warehouses: {
    warehouseId: string;
    warehouseName: string;
    totalUnits: number;
    reservedUnits: number;
    availableUnits: number;
  }[];
}

export interface ReservationDetail {
  id: string;
  productId: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  status: 'pending' | 'confirmed' | 'released';
  expiresAt: string;
  createdAt: string;
  idempotencyKey: string | null;
}

export const dbService = {
  isPrismaEnabled(): boolean {
    return !!process.env.DATABASE_URL && !!prisma;
  },

  async getProducts(): Promise<ProductWithStock[]> {
    if (this.isPrismaEnabled() && prisma) {
      // 1. Trigger database-wide lazy cleanup for expired reservations
      await this.cleanupExpired();

      // 2. Fetch all products, warehouses, and inventories
      const products = await prisma.product.findMany({
        include: {
          inventory: {
            include: {
              warehouse: true,
            },
          },
        },
        orderBy: { name: 'asc' },
      });

      return products.map((prod: any) => ({
        id: prod.id,
        name: prod.name,
        sku: prod.sku,
        description: prod.description,
        warehouses: prod.inventory.map((inv: any) => ({
          warehouseId: inv.warehouse.id,
          warehouseName: inv.warehouse.name,
          totalUnits: inv.totalUnits,
          reservedUnits: inv.reservedUnits,
          availableUnits: Math.max(0, inv.totalUnits - inv.reservedUnits),
        })),
      }));
    } else {
      // Use local database engine
      const data = await localDb.getProducts();
      return data.products.map((prod) => {
        // Find matching inventory
        const invs = data.inventory.filter((i) => i.productId === prod.id);
        const warehouses = invs.map((inv) => {
          const wh = data.warehouses.find((w) => w.id === inv.warehouseId);
          return {
            warehouseId: inv.warehouseId,
            warehouseName: wh ? wh.name : 'Unknown Warehouse',
            totalUnits: inv.totalUnits,
            reservedUnits: inv.reservedUnits,
            availableUnits: Math.max(0, inv.totalUnits - inv.reservedUnits),
          };
        });
        return {
          id: prod.id,
          name: prod.name,
          sku: prod.sku,
          description: prod.description || null,
          warehouses,
        };
      });
    }
  },

  async getWarehouses() {
    if (this.isPrismaEnabled() && prisma) {
      return prisma.warehouse.findMany({
        orderBy: { name: 'asc' },
      });
    } else {
      return localDb.getWarehouses();
    }
  },

  async createReservation(params: {
    productId: string;
    warehouseId: string;
    quantity: number;
    idempotencyKey?: string | null;
    durationSeconds?: number;
  }): Promise<ReservationDetail> {
    if (this.isPrismaEnabled() && prisma) {
      // 1. Run custom database-wide lazy clean before executing
      await this.cleanupExpired();

      const durationSecs = params.durationSeconds || 60;
      const expiresAt = new Date(Date.now() + durationSecs * 1000);

      // 2. Idempotency Check
      if (params.idempotencyKey) {
        const existing = await prisma.reservation.findUnique({
          where: { idempotencyKey: params.idempotencyKey },
          include: { product: true, warehouse: true },
        });
        if (existing) {
          return {
            id: existing.id,
            productId: existing.productId,
            productName: existing.product.name,
            warehouseId: existing.warehouseId,
            warehouseName: existing.warehouse.name,
            quantity: existing.quantity,
            status: existing.status as any,
            expiresAt: existing.expiresAt.toISOString(),
            createdAt: existing.createdAt.toISOString(),
            idempotencyKey: existing.idempotencyKey,
          };
        }
      }

      // 3. PostgreSQL Transaction with Atomic SQL update (Locking equivalent)
      return prisma.$transaction(async (tx: any) => {
        // Atomically update inventory if totalUnits - reservedUnits >= quantity
        // This relies on SQL engine properties. If multiple queries hit, exactly one updates (or none if stock runs out).
        const result = await tx.$executeRaw`
          UPDATE "Inventory"
          SET "reservedUnits" = "reservedUnits" + ${params.quantity}, "updatedAt" = NOW()
          WHERE "productId" = ${params.productId}
          AND "warehouseId" = ${params.warehouseId}
          AND "totalUnits" - "reservedUnits" >= ${params.quantity}
        `;

        // If zero rows affected, it is out of stock!
        if (result === 0) {
          const error = new Error('Insufficient stock available in this warehouse');
          (error as any).code = 'CONFLICT';
          throw error;
        }

        // Insert reservation record
        const reservation = await tx.reservation.create({
          data: {
            productId: params.productId,
            warehouseId: params.warehouseId,
            quantity: params.quantity,
            status: 'pending',
            expiresAt: expiresAt,
            idempotencyKey: params.idempotencyKey || null,
          },
          include: {
            product: true,
            warehouse: true,
          },
        });

        return {
          id: reservation.id,
          productId: reservation.productId,
          productName: reservation.product.name,
          warehouseId: reservation.warehouseId,
          warehouseName: reservation.warehouse.name,
          quantity: reservation.quantity,
          status: reservation.status as any,
          expiresAt: reservation.expiresAt.toISOString(),
          createdAt: reservation.createdAt.toISOString(),
          idempotencyKey: reservation.idempotencyKey,
        };
      });
    } else {
      // Local Memory Engine
      const { reservation, duplicated } = await localDb.createReservation(params);
      const data = await localDb.getProducts();
      const prod = data.products.find((p) => p.id === reservation.productId);
      const wh = data.warehouses.find((w) => w.id === reservation.warehouseId);

      return {
        id: reservation.id,
        productId: reservation.productId,
        productName: prod ? prod.name : 'Unknown Product',
        warehouseId: reservation.warehouseId,
        warehouseName: wh ? wh.name : 'Unknown Warehouse',
        quantity: reservation.quantity,
        status: reservation.status,
        expiresAt: reservation.expiresAt,
        createdAt: reservation.createdAt,
        idempotencyKey: reservation.idempotencyKey,
      };
    }
  },

  async confirmReservation(id: string, idempotencyKey?: string | null): Promise<ReservationDetail> {
    if (this.isPrismaEnabled() && prisma) {
      // Trigger lazy cleanup first
      await this.cleanupExpired();

      return prisma.$transaction(async (tx: any) => {
        const res = await tx.reservation.findUnique({
          where: { id },
          include: { product: true, warehouse: true },
        });

        if (!res) {
          throw new Error('Reservation not found');
        }

        if (res.status === 'confirmed') {
          return {
            id: res.id,
            productId: res.productId,
            productName: res.product.name,
            warehouseId: res.warehouseId,
            warehouseName: res.warehouse.name,
            quantity: res.quantity,
            status: 'confirmed' as const,
            expiresAt: res.expiresAt.toISOString(),
            createdAt: res.createdAt.toISOString(),
            idempotencyKey: res.idempotencyKey,
          };
        }

        const now = new Date();
        if (res.status === 'released' || res.expiresAt < now) {
          // If status is still pending but expired, run cleanup routines
          if (res.status === 'pending') {
            await tx.$executeRaw`
              UPDATE "Inventory"
              SET "reservedUnits" = GREATEST(0, "reservedUnits" - ${res.quantity}), "updatedAt" = NOW()
              WHERE "productId" = ${res.productId}
              AND "warehouseId" = ${res.warehouseId}
            `;
            await tx.reservation.update({
              where: { id },
              data: { status: 'released' },
            });
          }

          const error = new Error('The reservation has expired');
          (error as any).code = 'GONE';
          throw error;
        }

        // Atomically transition from pending to confirmed, adjusting totalUnits and reservedUnits
        // Deduct actual total stock & lower reservedUnits
        await tx.$executeRaw`
          UPDATE "Inventory"
          SET "totalUnits" = GREATEST(0, "totalUnits" - ${res.quantity}),
              "reservedUnits" = GREATEST(0, "reservedUnits" - ${res.quantity}),
              "updatedAt" = NOW()
          WHERE "productId" = ${res.productId}
          AND "warehouseId" = ${res.warehouseId}
        `;

        const updated = await tx.reservation.update({
          where: { id },
          data: { status: 'confirmed' },
        });

        return {
          id: updated.id,
          productId: updated.productId,
          productName: res.product.name,
          warehouseId: updated.warehouseId,
          warehouseName: res.warehouse.name,
          quantity: updated.quantity,
          status: 'confirmed' as const,
          expiresAt: updated.expiresAt.toISOString(),
          createdAt: updated.createdAt.toISOString(),
          idempotencyKey: updated.idempotencyKey,
        };
      });
    } else {
      // Local Memory Engine
      const reservation = await localDb.confirmReservation(id, idempotencyKey);
      const data = await localDb.getProducts();
      const prod = data.products.find((p) => p.id === reservation.productId);
      const wh = data.warehouses.find((w) => w.id === reservation.warehouseId);

      return {
        id: reservation.id,
        productId: reservation.productId,
        productName: prod ? prod.name : 'Unknown Product',
        warehouseId: reservation.warehouseId,
        warehouseName: wh ? wh.name : 'Unknown Warehouse',
        quantity: reservation.quantity,
        status: reservation.status,
        expiresAt: reservation.expiresAt,
        createdAt: reservation.createdAt,
        idempotencyKey: reservation.idempotencyKey,
      };
    }
  },

  async releaseReservation(id: string): Promise<ReservationDetail> {
    if (this.isPrismaEnabled() && prisma) {
      return prisma.$transaction(async (tx: any) => {
        const res = await tx.reservation.findUnique({
          where: { id },
          include: { product: true, warehouse: true },
        });

        if (!res) {
          throw new Error('Reservation not found');
        }

        if (res.status === 'pending') {
          // Return reservedUnits back to inventory
          await tx.$executeRaw`
            UPDATE "Inventory"
            SET "reservedUnits" = GREATEST(0, "reservedUnits" - ${res.quantity}), "updatedAt" = NOW()
            WHERE "productId" = ${res.productId}
            AND "warehouseId" = ${res.warehouseId}
          `;

          const updated = await tx.reservation.update({
            where: { id },
            data: { status: 'released' },
          });

          return {
            id: updated.id,
            productId: updated.productId,
            productName: res.product.name,
            warehouseId: updated.warehouseId,
            warehouseName: res.warehouse.name,
            quantity: updated.quantity,
            status: 'released' as const,
            expiresAt: updated.expiresAt.toISOString(),
            createdAt: updated.createdAt.toISOString(),
            idempotencyKey: updated.idempotencyKey,
          };
        }

        return {
          id: res.id,
          productId: res.productId,
          productName: res.product.name,
          warehouseId: res.warehouseId,
          warehouseName: res.warehouse.name,
          quantity: res.quantity,
          status: res.status as any,
          expiresAt: res.expiresAt.toISOString(),
          createdAt: res.createdAt.toISOString(),
          idempotencyKey: res.idempotencyKey,
        };
      });
    } else {
      // Local Memory Engine
      const reservation = await localDb.releaseReservation(id);
      const data = await localDb.getProducts();
      const prod = data.products.find((p) => p.id === reservation.productId);
      const wh = data.warehouses.find((w) => w.id === reservation.warehouseId);

      return {
        id: reservation.id,
        productId: reservation.productId,
        productName: prod ? prod.name : 'Unknown Product',
        warehouseId: reservation.warehouseId,
        warehouseName: wh ? wh.name : 'Unknown Warehouse',
        quantity: reservation.quantity,
        status: reservation.status,
        expiresAt: reservation.expiresAt,
        createdAt: reservation.createdAt,
        idempotencyKey: reservation.idempotencyKey,
      };
    }
  },

  async getReservationById(id: string): Promise<ReservationDetail | null> {
    if (this.isPrismaEnabled() && prisma) {
      const res = await prisma.reservation.findUnique({
        where: { id },
        include: { product: true, warehouse: true },
      });
      if (!res) return null;
      return {
        id: res.id,
        productId: res.productId,
        productName: res.product.name,
        warehouseId: res.warehouseId,
        warehouseName: res.warehouse.name,
        quantity: res.quantity,
        status: res.status as any,
        expiresAt: res.expiresAt.toISOString(),
        createdAt: res.createdAt.toISOString(),
        idempotencyKey: res.idempotencyKey,
      };
    } else {
      const dbData = await localDb.getProducts();
      const res = dbData.reservations.find((r) => r.id === id);
      if (!res) return null;
      const prod = dbData.products.find((p) => p.id === res.productId);
      const wh = dbData.warehouses.find((w) => w.id === res.warehouseId);
      return {
        id: res.id,
        productId: res.productId,
        productName: prod ? prod.name : 'Unknown Product',
        warehouseId: res.warehouseId,
        warehouseName: wh ? wh.name : 'Unknown Warehouse',
        quantity: res.quantity,
        status: res.status,
        expiresAt: res.expiresAt,
        createdAt: res.createdAt,
        idempotencyKey: res.idempotencyKey,
      };
    }
  },

  async cleanupExpired(): Promise<number> {
    if (this.isPrismaEnabled() && prisma) {
      const now = new Date();
      // Find all expired pending reservations
      const expiredList = await prisma.reservation.findMany({
        where: {
          status: 'pending',
          expiresAt: { lt: now },
        },
      });

      if (expiredList.length === 0) return 0;

      let releasedCount = 0;
      for (const res of expiredList) {
        try {
          await prisma.$transaction(async (tx: any) => {
            // Put reservedUnits back
            await tx.$executeRaw`
              UPDATE "Inventory"
              SET "reservedUnits" = GREATEST(0, "reservedUnits" - ${res.quantity}), "updatedAt" = NOW()
              WHERE "productId" = ${res.productId}
              AND "warehouseId" = ${res.warehouseId}
            `;
            // Set status of reservation to released
            await tx.reservation.update({
              where: { id: res.id },
              data: { status: 'released' },
            });
            releasedCount++;
          });
        } catch (err) {
          console.error(`Failed to cleanup expired reservation ${res.id}:`, err);
        }
      }
      return releasedCount;
    } else {
      const wasModified = await localDb.forceCleanupExpired();
      return wasModified ? 1 : 0;
    }
  },
};
