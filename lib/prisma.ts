import { PrismaClient } from '@prisma/client';

declare global {
  var prisma: PrismaClient | undefined;
}

const prisma = global.prisma || (process.env.DATABASE_URL ? new PrismaClient() : undefined);

if (process.env.NODE_ENV !== 'production') {
  global.prisma = prisma;
}

export { prisma };
