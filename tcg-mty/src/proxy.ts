import { NextResponse } from "next/server";
import { auth } from "@/auth";

type Role = "BUYER" | "SELLER" | "STORE_STAFF" | "SUPER_ADMIN";

const RULES: { prefix: string; roles?: Role[]; deniedRedirect?: string }[] = [
  { prefix: "/admin", roles: ["SUPER_ADMIN"] },
  { prefix: "/api/admin", roles: ["SUPER_ADMIN"] },
  { prefix: "/store-dashboard", roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { prefix: "/api/store", roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { prefix: "/mostrador", roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { prefix: "/publicar", roles: ["SELLER", "SUPER_ADMIN"], deniedRedirect: "/perfil?vendedor=1" },
  { prefix: "/carpeta", roles: ["SELLER", "SUPER_ADMIN"], deniedRedirect: "/perfil?vendedor=1" },
  { prefix: "/perfil" },
  { prefix: "/wallet" },
  { prefix: "/pedidos" },
  { prefix: "/carrito" },
  { prefix: "/pagos" },
  { prefix: "/checkout" },
  { prefix: "/notificaciones" },
  { prefix: "/ofertas" },
  { prefix: "/api/offers" },
  { prefix: "/api/loot" },
  { prefix: "/intercambios" },
  { prefix: "/api/trades" },
  { prefix: "/watchlist" },
  { prefix: "/api/price-watch" },
  { prefix: "/comprar" },
  { prefix: "/api/listings" },
  { prefix: "/subastas/nueva", roles: ["SELLER", "STORE_STAFF", "SUPER_ADMIN"], deniedRedirect: "/perfil?vendedor=1" },
  { prefix: "/api/cart" },
  { prefix: "/api/catalog" },
  { prefix: "/api/me" },
];

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const rule = RULES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (!rule) return NextResponse.next();

  const isApi = pathname.startsWith("/api/");
  const user = req.auth?.user;

  if (!user?.id) {
    if (isApi) return NextResponse.json({ error: "Sesión requerida." }, { status: 401 });
    const login = new URL("/login", req.nextUrl.origin);
    login.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }

  if (rule.roles && !rule.roles.includes(user.role)) {
    if (isApi) return NextResponse.json({ error: "Permisos insuficientes." }, { status: 403 });
    return NextResponse.redirect(new URL(rule.deniedRedirect ?? "/", req.nextUrl.origin));
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    "/admin/:path*",
    "/api/admin/:path*",
    "/store-dashboard/:path*",
    "/api/store/:path*",
    "/ofertas/:path*",
    "/api/offers/:path*",
    "/api/loot/:path*",
    "/intercambios/:path*",
    "/api/trades/:path*",
    "/watchlist/:path*",
    "/api/price-watch/:path*",
    "/api/me/:path*",
    "/comprar/:path*",
    "/api/listings/:path*",
    "/subastas/nueva",
    "/mostrador/:path*",
    "/publicar/:path*",
    "/carpeta/:path*",
    "/perfil/:path*",
    "/wallet/:path*",
    "/pedidos/:path*",
    "/carrito/:path*",
    "/pagos/:path*",
    "/checkout/:path*",
    "/notificaciones/:path*",
    "/api/cart/:path*",
    "/api/catalog/:path*",
  ],
};
