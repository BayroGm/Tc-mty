import "server-only";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";

export type AppRole = "BUYER" | "SELLER" | "STORE_STAFF" | "SUPER_ADMIN";

export const SELLER_ROLES: AppRole[] = ["SELLER", "SUPER_ADMIN"];
export const COUNTER_ROLES: AppRole[] = ["STORE_STAFF", "SUPER_ADMIN"];
export const ADMIN_ROLES: AppRole[] = ["SUPER_ADMIN"];

async function loadUser(userId: string) {
  return db.user.findUnique({ where: { id: userId }, include: { wallet: true, store: true } });
}

/** Returns the signed-in user (with wallet and store) or null. Always request-time. */
export async function getOptionalUser() {
  await connection();
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await loadUser(session.user.id);
  if (!user || user.suspendedAt) return null;
  return user;
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getOptionalUser>>>;

/** For pages and server actions: redirects to /login when there is no valid session. */
export async function getCurrentUser(): Promise<CurrentUser> {
  const user = await getOptionalUser();
  if (!user) redirect("/login");
  return user;
}

/** For pages: redirects when the user lacks one of the roles. */
export async function requireRole(roles: AppRole[], fallback = "/") {
  const user = await getCurrentUser();
  if (!roles.includes(user.role)) redirect(fallback);
  return user;
}

export function hasRole(user: { role: string }, roles: AppRole[]) {
  return roles.includes(user.role as AppRole);
}

export class AuthorizationError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** For route handlers: throws AuthorizationError (map to 401/403) instead of redirecting. */
export async function authorizeApi(roles?: AppRole[]) {
  const user = await getOptionalUser();
  if (!user) throw new AuthorizationError("Sesión requerida.", 401);
  if (roles && !roles.includes(user.role)) throw new AuthorizationError("Permisos insuficientes.", 403);
  return user;
}
