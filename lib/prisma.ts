import { PrismaClient } from '@prisma/client';

// Evita criar múltiplas instâncias do PrismaClient em hot-reload (dev)
// e reaproveita a conexão entre invocações serverless.
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
