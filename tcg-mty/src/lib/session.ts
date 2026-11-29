import "server-only";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { DEMO_COOKIE } from "@/lib/config";

export async function getCurrentUser() {
  await connection();
  const store = await cookies();
  const handle = store.get(DEMO_COOKIE)?.value ?? "sofia";
  const user =
    (await db.user.findUnique({ where: { handle }, include: { wallet: true, store: true } })) ??
    (await db.user.findFirst({ include: { wallet: true, store: true }, orderBy: { createdAt: "asc" } }));
  if (!user) throw new Error("No hay usuarios. Ejecuta `npx prisma db seed`.");
  return user;
}

export type CurrentUser = Awaited<ReturnType<typeof getCurrentUser>>;

export async function getDemoUsers() {
  return db.user.findMany({
    select: { id: true, name: true, handle: true, role: true, tagline: true, avatarColor: true },
    orderBy: { createdAt: "asc" },
  });
}
