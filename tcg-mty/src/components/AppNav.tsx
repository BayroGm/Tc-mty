"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, BellRing, BookOpenCheck, Compass, Crosshair, Gavel, Hammer, HandCoins, LayoutDashboard, Package, PlusCircle, QrCode, ScanLine, Sparkles, Store, Users, Wallet } from "lucide-react";

const PRIMARY = [
  { href: "/", label: "Explorar", icon: Compass },
  { href: "/publicar", label: "Publicar", icon: PlusCircle },
  { href: "/pedidos", label: "Pedidos", icon: Package },
  { href: "/carpeta", label: "Carpeta", icon: BookOpenCheck },
  { href: "/wallet", label: "Wallet", icon: Wallet },
];

const DISCOVER = [
  { href: "/subastas", label: "Subastas", icon: Hammer },
  { href: "/loot", label: "Hora de Loot", icon: Sparkles },
  { href: "/bounties", label: "Se Busca", icon: Crosshair },
  { href: "/escanear", label: "Escanear QR", icon: QrCode },
];

const OPS = [
  { href: "/ofertas", label: "Ofertas", icon: HandCoins, roles: ["BUYER", "SELLER", "STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/intercambios", label: "Intercambios", icon: ArrowLeftRight, roles: ["BUYER", "SELLER", "STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/watchlist", label: "Watchlist", icon: BellRing, roles: ["BUYER", "SELLER", "STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/mostrador", label: "Mostrador tienda", icon: ScanLine, roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/store-dashboard", label: "Portal de tienda", icon: Store, roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/store-dashboard/loot", label: "Drops de Loot", icon: Sparkles, roles: ["STORE_STAFF", "SUPER_ADMIN"] },
  { href: "/admin", label: "Super Admin", icon: LayoutDashboard, roles: ["SUPER_ADMIN"] },
  { href: "/admin/disputes", label: "Disputas", icon: Gavel, roles: ["SUPER_ADMIN"] },
  { href: "/admin/usuarios", label: "Usuarios y roles", icon: Users, roles: ["SUPER_ADMIN"] },
];

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/carta");
  if (href === "/carpeta") return pathname.startsWith("/carpeta") || pathname.startsWith("/checkout");
  if (href === "/admin") return pathname === "/admin";
  if (href === "/store-dashboard") return pathname === "/store-dashboard";
  return pathname.startsWith(href);
}

export function AppNav({ role }: { role: string | null }) {
  return (
    <Suspense fallback={<NavShell pathname="" role={role} />}>
      <NavWithPath role={role} />
    </Suspense>
  );
}

function NavWithPath({ role }: { role: string | null }) {
  return <NavShell pathname={usePathname()} role={role} />;
}

function NavShell({ pathname, role }: { pathname: string; role: string | null }) {
  const ops = OPS.filter((item) => role !== null && item.roles.includes(role));

  return (
    <>
      <aside className="sticky top-12 hidden h-[calc(100vh-3rem)] w-60 shrink-0 flex-col border-r border-line px-4 py-6 lg:flex">
        <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
          <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-gold to-mana text-sm font-black text-ink">MTY</span>
          <span className="leading-tight">
            <span className="block text-base font-bold tracking-tight">TCG MTY</span>
            <span className="block text-[11px] text-white/45">Cartas · Escrow · Tiendas</span>
          </span>
        </Link>
        <nav className="flex flex-col gap-1">
          {PRIMARY.map((item) => (
            <NavLink key={item.href} {...item} active={isActive(pathname, item.href)} />
          ))}
        </nav>
        <p className="mt-8 mb-2 px-3 text-[11px] font-semibold tracking-wider text-white/35 uppercase">En vivo</p>
        <nav className="flex flex-col gap-1">
          {DISCOVER.map((item) => (
            <NavLink key={item.href} {...item} active={isActive(pathname, item.href)} />
          ))}
        </nav>
        {ops.length > 0 && (
          <>
            <p className="mt-8 mb-2 px-3 text-[11px] font-semibold tracking-wider text-white/35 uppercase">Operación</p>
            <nav className="flex flex-col gap-1">
              {ops.map((item) => (
                <NavLink key={item.href} href={item.href} label={item.label} icon={item.icon} active={isActive(pathname, item.href)} />
              ))}
            </nav>
          </>
        )}
        <div className="mt-auto rounded-xl border border-line bg-panel p-3 text-[11px] leading-relaxed text-white/50">
          Pagos con Mercado Pago · Escrow liberado solo al validar el PIN en tienda.
        </div>
      </aside>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {PRIMARY.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <Link key={href} href={href} className={`flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium ${active ? "text-gold" : "text-white/50"}`}>
                <Icon className="size-5" strokeWidth={active ? 2.4 : 1.8} />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}

function NavLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Compass; active: boolean }) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
        active ? "bg-white/[0.07] text-white" : "text-white/55 hover:bg-white/[0.04] hover:text-white"
      }`}
    >
      <Icon className={`size-[18px] ${active ? "text-gold" : ""}`} />
      {label}
    </Link>
  );
}
