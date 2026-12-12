"use client";

import { useState, useTransition } from "react";
import { Ban, Loader2, Save, ShieldCheck } from "lucide-react";
import { setUserSuspended, updateUserAccess } from "@/lib/admin-actions";
import { btn, input } from "@/components/ui";

const ROLES = [
  { value: "BUYER", label: "Comprador" },
  { value: "SELLER", label: "Vendedor" },
  { value: "STORE_STAFF", label: "Staff de tienda" },
  { value: "SUPER_ADMIN", label: "Super Admin" },
] as const;

type RoleValue = (typeof ROLES)[number]["value"];

export function UserAccessEditor({
  userId,
  isSelf,
  role,
  storeId,
  suspended,
  stores,
}: {
  userId: string;
  isSelf: boolean;
  role: RoleValue;
  storeId: string | null;
  suspended: boolean;
  stores: { id: string; name: string }[];
}) {
  const [nextRole, setNextRole] = useState<RoleValue>(role);
  const [nextStore, setNextStore] = useState(storeId ?? stores[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = nextRole !== role || (nextRole === "STORE_STAFF" && nextStore !== storeId);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select value={nextRole} disabled={isSelf} onChange={(e) => setNextRole(e.target.value as RoleValue)} className={`${input} w-auto py-1.5 text-xs`}>
        {ROLES.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      {nextRole === "STORE_STAFF" && (
        <select value={nextStore} onChange={(e) => setNextStore(e.target.value)} className={`${input} w-auto py-1.5 text-xs`}>
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        disabled={!dirty || pending}
        onClick={() => startTransition(async () => setMessage((await updateUserAccess(userId, { role: nextRole, storeId: nextRole === "STORE_STAFF" ? nextStore : null })).message))}
        className={`${btn.primary} px-3 py-1.5 text-xs`}
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
        Guardar
      </button>
      {!isSelf && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (!suspended && !confirm("¿Suspender esta cuenta? Se cerrarán sus sesiones y se pausarán sus publicaciones.")) return;
            startTransition(async () => setMessage((await setUserSuspended(userId, !suspended)).message));
          }}
          className={`${btn.ghost} px-2 py-1.5 text-xs ${suspended ? "text-emerald-300" : "text-rose-300"}`}
        >
          {suspended ? <ShieldCheck className="size-3.5" /> : <Ban className="size-3.5" />}
          {suspended ? "Reactivar" : "Suspender"}
        </button>
      )}
      {message && <p className="w-full text-right text-[11px] text-white/55">{message}</p>}
    </div>
  );
}
