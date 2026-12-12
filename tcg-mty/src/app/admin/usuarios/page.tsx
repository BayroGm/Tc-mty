import { Suspense } from "react";
import { db } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { PageHeader, PageSkeleton, Panel, input } from "@/components/ui";
import { UserAccessEditor } from "@/components/UserAccessEditor";

export default function AdminUsersPage(props: PageProps<"/admin/usuarios">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminUsers {...props} />
    </Suspense>
  );
}

async function AdminUsers({ searchParams }: PageProps<"/admin/usuarios">) {
  const [sp, admin] = await Promise.all([searchParams, requireRole(ADMIN_ROLES)]);
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const [users, stores] = await Promise.all([
    db.user.findMany({
      where: q ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { name: { contains: q, mode: "insensitive" } }, { handle: { contains: q, mode: "insensitive" } }] } : {},
      include: { wallet: true, store: true, _count: { select: { listings: true, sales: true, purchases: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.store.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeZone: "America/Monterrey" });

  return (
    <div>
      <PageHeader eyebrow="Super Admin" title="Usuarios y roles" description="Asigna vendedores, staff de tienda (vinculado a su sucursal) y administradores. Suspender cierra todas las sesiones." />
      <form className="mb-4 max-w-md">
        <input name="q" defaultValue={q} placeholder="Buscar por correo, nombre o @usuario" className={input} />
      </form>
      <div className="space-y-2">
        {users.map((u) => (
          <Panel key={u.id} className={`flex flex-wrap items-center gap-4 p-4 ${u.suspendedAt ? "opacity-60" : ""}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {u.name ?? "Sin nombre"} {u.handle && <span className="text-xs font-normal text-white/45">@{u.handle}</span>}
              </p>
              <p className="truncate text-xs text-white/50">{u.email}</p>
              <p className="mt-1 text-[11px] text-white/40">
                Alta {fmt.format(u.createdAt)} · {u._count.listings} publicaciones · {u._count.sales} ventas · {u._count.purchases} compras · Wallet {formatMXN(u.wallet?.balanceCents ?? 0)}
                {u.rfc ? ` · RFC ${u.rfc}` : ""}
              </p>
            </div>
            <UserAccessEditor
              userId={u.id}
              isSelf={u.id === admin.id}
              role={u.role}
              storeId={u.storeId}
              suspended={Boolean(u.suspendedAt)}
              stores={stores.map((s) => ({ id: s.id, name: s.name }))}
            />
          </Panel>
        ))}
        {users.length === 0 && <p className="text-sm text-white/45">Sin resultados.</p>}
      </div>
    </div>
  );
}
