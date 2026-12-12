import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

if (existsSync(".env")) process.loadEnvFile(".env");

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL no está configurada.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const STORES = [
  { slug: "hobby-quest", name: "Hobby Quest", zone: "Centro", address: "Av. Juárez 845, Centro, Monterrey", hours: "Lun–Sáb 12:00–21:00", accent: "#f59e0b" },
  { slug: "goblin-depot", name: "Goblin Depot", zone: "San Nicolás", address: "Av. Universidad 1210, San Nicolás de los Garza", hours: "Mar–Dom 13:00–22:00", accent: "#22c55e" },
  { slug: "tienda-cumbres", name: "Tienda Cumbres", zone: "Cumbres", address: "Av. Paseo de los Leones 3300, Cumbres", hours: "Lun–Dom 11:00–21:00", accent: "#38bdf8" },
  { slug: "tienda-zona-tec", name: "Tienda Zona Tec", zone: "Zona Tec", address: "Av. Eugenio Garza Sada 2501, Tecnológico", hours: "Lun–Sáb 10:00–22:00", accent: "#a78bfa" },
];

async function main() {
  await db.systemSettings.upsert({
    where: { id: 1 },
    create: { id: 1, usdToMxnRate: Number(process.env.SEED_USD_TO_MXN ?? 18.2) },
    update: {},
  });
  for (const store of STORES) {
    await db.store.upsert({ where: { slug: store.slug }, create: store, update: {} });
  }
  const [stores, users] = await Promise.all([db.store.count(), db.user.count()]);
  console.log(`Seed listo → tiendas: ${stores}, usuarios registrados: ${users}. Los administradores se asignan con SUPER_ADMIN_EMAILS al iniciar sesión.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
