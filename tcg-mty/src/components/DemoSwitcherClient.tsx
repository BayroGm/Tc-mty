"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Bell, Loader2, ShieldCheck, ShoppingBag, Store, Tag, Wallet } from "lucide-react";
import { switchUser } from "@/lib/actions";

type DemoUser = { handle: string; name: string; role: string; avatarColor: string };

const MODES = [
  { role: "BUYER", label: "Comprador", icon: ShoppingBag },
  { role: "SELLER", label: "Vendedor", icon: Tag },
  { role: "STORE_STAFF", label: "Mostrador", icon: Store },
  { role: "SUPER_ADMIN", label: "Super Admin", icon: ShieldCheck },
];

export function DemoSwitcherClient({ currentHandle, balance, unread, users }: { currentHandle: string; balance: string; unread: number; users: DemoUser[] }) {
  const [pending, startTransition] = useTransition();
  const current = users.find((u) => u.handle === currentHandle);

  return (
    <div className="sticky top-0 z-50 border-b border-line bg-ink/85 backdrop-blur-xl">
      <div className="mx-auto flex h-11 max-w-7xl items-center gap-2 px-3 sm:px-6">
        <span className="hidden shrink-0 rounded-md bg-mana/15 px-2 py-0.5 text-[10px] font-bold tracking-wider text-mana uppercase sm:inline">Demo</span>
        <div className="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {MODES.map(({ role, label, icon: Icon }) => {
            const user = users.find((u) => u.role === role);
            if (!user) return null;
            const active = user.handle === currentHandle;
            return (
              <button
                key={role}
                type="button"
                disabled={pending}
                onClick={() => startTransition(() => switchUser(user.handle))}
                title={`${label}: ${user.name}`}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                  active ? "bg-white text-ink" : "text-white/60 hover:bg-white/[0.07] hover:text-white"
                }`}
              >
                <Icon className="size-3.5" />
                <span>{label}</span>
                <span className={`hidden md:inline ${active ? "text-ink/50" : "text-white/35"}`}>· {user.name.split(" ")[0]}</span>
              </button>
            );
          })}
          {pending && <Loader2 className="size-4 shrink-0 animate-spin text-white/50" />}
        </div>
        <Link href="/notificaciones" className="relative grid size-8 shrink-0 place-items-center rounded-full text-white/60 hover:bg-white/[0.07] hover:text-white" aria-label={`Notificaciones (${unread} sin leer)`}>
          <Bell className="size-4" />
          {unread > 0 && <span className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
        </Link>
        {current && (
          <Link href="/wallet" className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-panel py-0.5 pr-3 pl-0.5 text-xs">
            <span className="grid size-6 place-items-center rounded-full text-[11px] font-bold text-ink" style={{ background: current.avatarColor }}>
              {current.name[0]}
            </span>
            <Wallet className="hidden size-3.5 text-white/40 sm:block" />
            <span className="font-semibold tabular-nums">{balance}</span>
          </Link>
        )}
      </div>
    </div>
  );
}
