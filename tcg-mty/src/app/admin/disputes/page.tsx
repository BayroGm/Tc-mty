import { Suspense } from "react";
import Link from "next/link";
import { ExternalLink, FileDown, Gavel } from "lucide-react";
import { db } from "@/lib/db";
import { ADMIN_ROLES, requireRole } from "@/lib/session";
import { formatMXN } from "@/lib/config";
import { EmptyState, PageHeader, PageSkeleton, Panel, btn } from "@/components/ui";
import { StatusBadge } from "@/components/CardBadges";
import { DisputeConsole } from "@/components/DisputeConsole";

export default function AdminDisputesPage(props: PageProps<"/admin/disputes">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminDisputes {...props} />
    </Suspense>
  );
}

const RESOLUTION_LABEL: Record<string, string> = {
  RELEASE_SELLER: "Liberado 100% al vendedor",
  REFUND_BUYER: "Reembolso 100% al comprador",
  PARTIAL_REFUND: "Reembolso parcial",
  NO_ACTION: "Cerrada sin movimientos",
};

async function AdminDisputes({ searchParams }: PageProps<"/admin/disputes">) {
  const [sp] = await Promise.all([searchParams, requireRole(ADMIN_ROLES)]);
  const view = sp.view === "resueltas" ? "resueltas" : "activas";
  const disputes = await db.dispute.findMany({
    where: { status: view === "activas" ? { in: ["OPEN", "UNDER_REVIEW"] } : { in: ["RESOLVED_BUYER", "RESOLVED_SELLER", "CLOSED"] } },
    include: {
      openedBy: true,
      payment: { include: { user: true } },
      order: { include: { buyer: true, seller: true, store: true, listing: { include: { catalog: true } } } },
      qrCheckout: { include: { buyer: true, seller: true, orders: { include: { listing: { include: { catalog: true } } } } } },
    },
    orderBy: { createdAt: view === "activas" ? "asc" : "desc" },
    take: 50,
  });
  const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

  return (
    <div>
      <PageHeader
        eyebrow="Super Admin"
        title="Consola de disputas"
        description="Revisa la evidencia y ejecuta resoluciones atómicas: cada movimiento de dinero queda registrado en el ledger inmutable."
        action={
          <a href="/api/admin/export-csv" className={btn.secondary}>
            <FileDown className="size-4" /> Exportar CSV contable
          </a>
        }
      />
      <div className="mb-5 flex max-w-sm rounded-xl border border-line bg-panel p-1">
        {(["activas", "resueltas"] as const).map((v) => (
          <Link key={v} href={`/admin/disputes${v === "resueltas" ? "?view=resueltas" : ""}`} className={`flex-1 rounded-lg px-4 py-2 text-center text-sm font-semibold capitalize ${view === v ? "bg-white text-ink" : "text-white/60"}`}>
            {v}
          </Link>
        ))}
      </div>

      {disputes.length === 0 ? (
        <EmptyState icon={<Gavel className="size-8" />} title={view === "activas" ? "No hay disputas activas" : "Sin disputas resueltas"} />
      ) : (
        <div className="space-y-4">
          {disputes.map((d) => {
            const orders = d.order ? [d.order] : (d.qrCheckout?.orders ?? []);
            const frozen = orders.filter((o) => o.status === "DISPUTED");
            const frozenCents = frozen.reduce((s, o) => s + o.amountCents, 0);
            const buyer = d.order?.buyer ?? d.qrCheckout?.buyer ?? d.payment?.user ?? null;
            const seller = d.order?.seller ?? d.qrCheckout?.seller ?? null;
            const origin = d.order ? `Pedido en línea ${d.order.code}${d.order.store ? ` · ${d.order.store.name}` : ""}` : d.qrCheckout ? `Venta en mesa ${d.qrCheckout.code}` : d.payment ? `Pago Mercado Pago ${d.payment.externalPaymentId ?? d.payment.id}` : "Sin referencia";
            return (
              <Panel key={d.id} className="p-5">
                <div id={d.id} className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={d.status === "UNDER_REVIEW" ? "READY_FOR_PICKUP" : d.status === "OPEN" ? "ESCROW_HELD" : "COMPLETED"} />
                      <span className="text-xs text-white/50">{d.status === "UNDER_REVIEW" ? "En revisión" : d.status === "OPEN" ? "Abierta" : (RESOLUTION_LABEL[d.resolutionType ?? ""] ?? d.status)}</span>
                    </div>
                    <p className="mt-1 font-semibold">{origin}</p>
                    <p className="text-xs text-white/50">
                      Abierta {fmt.format(d.createdAt)}
                      {d.openedBy ? ` por ${d.openedBy.name ?? d.openedBy.email}` : " por el sistema"} · Comprador: {buyer?.name ?? buyer?.email ?? "—"} · Vendedor: {seller?.name ?? seller?.email ?? "—"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-white/45">{view === "activas" ? "Congelado en Escrow" : "Monto en disputa"}</p>
                    <p className="text-2xl font-bold tabular-nums">{formatMXN(view === "activas" ? frozenCents : d.amountCents)}</p>
                    {d.refundCents > 0 && <p className="text-[11px] text-emerald-300">Reembolsado {formatMXN(d.refundCents)}</p>}
                  </div>
                </div>

                <p className="mt-3 rounded-xl bg-white/[0.03] p-3 text-sm whitespace-pre-line text-white/80">{d.reason}</p>

                {orders.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs">
                    {orders.map((o) => (
                      <li key={o.id} className="flex justify-between gap-2 text-white/65">
                        <span className="truncate">
                          {o.quantity}× {o.listing.catalog.name} · {o.listing.condition} · {o.listing.language} · {o.listing.finish}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {formatMXN(o.amountCents)} <span className="text-white/40">({o.status})</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {d.evidenceUrls.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {d.evidenceUrls.map((url, idx) => (
                      <a key={url} href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs text-sky-300 hover:bg-white/[0.04]">
                        <ExternalLink className="size-3" /> Evidencia {idx + 1} · {new URL(url).hostname}
                      </a>
                    ))}
                  </div>
                )}

                {view === "activas" ? (
                  <DisputeConsole disputeId={d.id} status={d.status} frozenCents={frozenCents} hasFunds={frozen.length > 0} />
                ) : (
                  d.resolution && <p className="mt-3 text-sm text-white/60">Resolución: {d.resolution}</p>
                )}
              </Panel>
            );
          })}
        </div>
      )}
    </div>
  );
}
