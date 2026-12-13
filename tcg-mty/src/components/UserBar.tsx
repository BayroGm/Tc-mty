import Link from "next/link";
import { ArrowLeftRight, Bell, BellRing, Crosshair, FolderOpen, HandCoins, LogIn, LogOut, Settings, ShoppingCart, User, Wallet, Hammer, Sparkles } from "lucide-react";
import { db } from "@/lib/db";
import { getOptionalUser } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { signOutAction } from "@/lib/auth-actions";
import { CelebrationWatcher } from "@/components/xp/CelebrationWatcher";
import { LevelPill, XpBar } from "@/components/xp/LevelBadges";

const ROLE_LABEL: Record<string, string> = {
  BUYER: "Comprador",
  SELLER: "Vendedor",
  STORE_STAFF: "Staff de tienda",
  SUPER_ADMIN: "Super Admin",
};

export async function UserBar() {
  const user = await getOptionalUser();

  return (
    <div className="sticky top-0 z-50 border-b border-line bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex h-12 max-w-7xl items-center gap-2 px-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2 lg:hidden">
          <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-gold to-mana text-[10px] font-black text-ink">MTY</span>
          <span className="text-sm font-bold">TCG MTY</span>
        </Link>
        <div className="flex-1" />
        {user ? <SignedIn user={user} /> : <SignedOut />}
      </div>
    </div>
  );
}

function SignedOut() {
  return (
    <Link href="/login" className="flex items-center gap-1.5 rounded-full bg-gold px-3.5 py-1.5 text-xs font-semibold text-ink hover:brightness-110">
      <LogIn className="size-3.5" /> Iniciar sesión
    </Link>
  );
}

async function SignedIn({ user }: { user: NonNullable<Awaited<ReturnType<typeof getOptionalUser>>> }) {
  const [unread, cartCount] = await Promise.all([
    db.notification.count({ where: { userId: user.id, readAt: null } }),
    db.cartItem.aggregate({ _sum: { quantity: true }, where: { userId: user.id } }),
  ]);
  const cart = cartCount._sum.quantity ?? 0;
  const displayName = user.name ?? user.email ?? "Mi cuenta";

  return (
    <>
      <CelebrationWatcher />
      <Link href="/perfil#nivel" className="hidden sm:block" aria-label={`Nivel ${user.level}`}>
        <LevelPill level={user.level} />
      </Link>
      <Link href="/carrito" className="relative grid size-9 place-items-center rounded-full text-white/60 hover:bg-white/[0.07] hover:text-white" aria-label={`Carrito (${cart})`}>
        <ShoppingCart className="size-4" />
        {cart > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-gold px-1 text-[9px] font-bold text-ink">{cart > 9 ? "9+" : cart}</span>}
      </Link>
      <Link href="/notificaciones" className="relative grid size-9 place-items-center rounded-full text-white/60 hover:bg-white/[0.07] hover:text-white" aria-label={`Notificaciones (${unread} sin leer)`}>
        <Bell className="size-4" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
      </Link>
      <Link href="/wallet" className="hidden items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs sm:flex">
        <Wallet className="size-3.5 text-white/40" />
        <span className="font-semibold tabular-nums">{formatMXN(user.wallet?.balanceCents ?? 0)}</span>
      </Link>
      <details className="group relative">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full p-0.5 hover:bg-white/[0.07] [&::-webkit-details-marker]:hidden">
          {user.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={user.image} alt="" className="size-8 rounded-full object-cover" referrerPolicy="no-referrer" />
          ) : (
            <span className="grid size-8 place-items-center rounded-full text-xs font-bold text-ink" style={{ background: user.avatarColor }}>
              {displayName[0]?.toUpperCase()}
            </span>
          )}
        </summary>
        <div className="absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-line bg-panel-2 shadow-2xl shadow-black/60">
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            <p className="truncate text-[11px] text-white/45">{user.email}</p>
            <p className="mt-1 text-[10px] font-bold tracking-wider text-gold uppercase">
              {ROLE_LABEL[user.role]}
              {user.store ? ` · ${user.store.name}` : ""}
            </p>
            <div className="mt-2">
              <XpBar xp={user.xp} compact />
              <p className="mt-1 text-[10px] text-white/45 tabular-nums">Nivel {user.level} · {user.xp.toLocaleString("es-MX")} XP</p>
            </div>
          </div>
          <Link href="/perfil" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <User className="size-4 text-white/50" /> Mi perfil
          </Link>
          {user.handle && (
            <Link href={`/@${user.handle}`} className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
              <FolderOpen className="size-4 text-white/50" /> Mi carpeta pública
            </Link>
          )}
          <Link href="/perfil/ajustes" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <Settings className="size-4 text-white/50" /> Ajustes y WhatsApp
          </Link>
          <Link href="/subastas" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <Hammer className="size-4 text-white/50" /> Subastas
          </Link>
          <Link href="/loot" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <Sparkles className="size-4 text-white/50" /> Hora de Loot
          </Link>
          <Link href="/ofertas" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <HandCoins className="size-4 text-white/50" /> Mis ofertas
          </Link>
          <Link href="/bounties" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <Crosshair className="size-4 text-white/50" /> Se Busca · Bounties
          </Link>
          <Link href="/intercambios" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <ArrowLeftRight className="size-4 text-white/50" /> Intercambios
          </Link>
          <Link href="/watchlist" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <BellRing className="size-4 text-white/50" /> Watchlist
          </Link>
          <Link href="/wallet" className="flex items-center gap-2 px-4 py-2.5 text-sm hover:bg-white/[0.05]">
            <Wallet className="size-4 text-white/50" /> Wallet · {formatMXN(user.wallet?.balanceCents ?? 0)}
          </Link>
          <form action={signOutAction}>
            <button type="submit" className="flex w-full items-center gap-2 border-t border-line px-4 py-2.5 text-left text-sm text-rose-200 hover:bg-white/[0.05]">
              <LogOut className="size-4" /> Cerrar sesión
            </button>
          </form>
        </div>
      </details>
    </>
  );
}
