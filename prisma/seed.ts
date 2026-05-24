import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding database...');

  // 1. Create Products
  const products = [
    {
      name: 'iPhone 15 Pro',
      sku: 'IPH15PRO',
      description: 'Titanium design, A17 Pro chip, customizable Action button, and a powerful 3x Telephoto camera.',
    },
    {
      name: 'MacBook Pro 14"',
      sku: 'MBP14M3',
      description: 'Apple M3 Pro chip, 14.2-inch Liquid Retina XDR display, 18GB unified memory, 512GB SSD.',
    },
    {
      name: 'iPad Pro 11"',
      sku: 'IPADPRO11',
      description: 'M4 chip, Ultra Retina XDR display, superfast Wi-Fi 6E, and support for Apple Pencil Pro.',
    },
    {
      name: 'AirPods Pro (2nd Gen)',
      sku: 'AIRPODSPRO2',
      description: 'Active Noise Cancellation, Transparency mode, Adaptive Audio, and MagSafe Charging Case (USB-C).',
    },
  ];

  const createdProducts = [];
  for (const prod of products) {
    const p = await prisma.product.upsert({
      where: { sku: prod.sku },
      update: prod,
      create: prod,
    });
    createdProducts.push(p);
  }
  console.log(`Seeded ${createdProducts.length} products.`);

  // 2. Create Warehouses
  const warehouses = [
    { name: 'Mumbai Logistics Center', location: 'Mumbai, India' },
    { name: 'Bengaluru Tech Hub', location: 'Bengaluru, India' },
    { name: 'Delhi NCR Fulfillment', location: 'Delhi, India' },
  ];

  const createdWarehouses = [];
  for (const wh of warehouses) {
    // We search by name or create
    const existing = await prisma.warehouse.findFirst({
      where: { name: wh.name },
    });
    if (existing) {
      createdWarehouses.push(existing);
    } else {
      const w = await prisma.warehouse.create({ data: wh });
      createdWarehouses.push(w);
    }
  }
  console.log(`Seeded ${createdWarehouses.length} warehouses.`);

  // 3. Create Inventories
  // Let's create full inventories for all products across warehouses
  const stocks = [
    // iPhone 15 Pro
    { prodIdx: 0, whIdx: 0, total: 10 }, // Mumbai
    { prodIdx: 0, whIdx: 1, total: 5 },  // Bengaluru
    { prodIdx: 0, whIdx: 2, total: 2 },  // Delhi (low stock to test concurrency!)

    // MacBook Pro 14"
    { prodIdx: 1, whIdx: 0, total: 0 },  // Mumbai Out of stock
    { prodIdx: 1, whIdx: 1, total: 8 },  // Bengaluru
    { prodIdx: 1, whIdx: 2, total: 4 },  // Delhi

    // iPad Pro 11"
    { prodIdx: 2, whIdx: 0, total: 12 }, // Mumbai
    { prodIdx: 2, whIdx: 1, total: 15 }, // Bengaluru
    { prodIdx: 2, whIdx: 2, total: 0 },  // Delhi Out of Stock

    // AirPods Pro
    { prodIdx: 3, whIdx: 0, total: 40 }, // Mumbai
    { prodIdx: 3, whIdx: 1, total: 50 }, // Bengaluru
    { prodIdx: 3, whIdx: 2, total: 35 }, // Delhi
  ];

  for (const stock of stocks) {
    const product = createdProducts[stock.prodIdx];
    const warehouse = createdWarehouses[stock.whIdx];

    await prisma.inventory.upsert({
      where: {
        productId_warehouseId: {
          productId: product.id,
          warehouseId: warehouse.id,
        },
      },
      update: {
        totalUnits: stock.total,
        // Reset reserved stock on clean seed
        reservedUnits: 0,
      },
      create: {
        productId: product.id,
        warehouseId: warehouse.id,
        totalUnits: stock.total,
        reservedUnits: 0,
      },
    });
  }

  console.log('Seeded inventory records successfully.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
