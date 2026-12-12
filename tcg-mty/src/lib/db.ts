import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL no está configurada.");
  const adapter = new PrismaPg({ connectionString, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
  return new PrismaClient({ adapter });
}

function devClient() {
  const cached = globalForPrisma.prisma;
  if (cached instanceof PrismaClient) return cached;
  // After `prisma generate` the hot-reloaded module exports a new PrismaClient class; a client cached from the
  // previous schema would reject new fields, so close it and build a fresh one.
  if (cached) void (cached as { $disconnect?: () => Promise<void> }).$disconnect?.().catch(() => undefined);
  const client = createClient();
  globalForPrisma.prisma = client;
  return client;
}

export const db = process.env.NODE_ENV === "production" ? createClient() : devClient();
