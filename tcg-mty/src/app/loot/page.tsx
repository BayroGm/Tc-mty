import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { Sparkles } from "lucide-react";
import { listLootDrops } from "@/lib/loot";
import { formatMXN } from "@/lib/config";
import { Countdown } from "@/components/Countdown";
import { EmptyState, PageHeader, PageSkeleton, Panel } from "@/components/ui";

export default function LootIndexPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <LootIndex />
    </Suspense>
  );
}

async function LootIndex() {
  await connection();
  const drops = await listLootDrops();
  const now = new Date();
  return (
    <div>
      <PageHeader
        eyebrow="Drops relámpago"
        title="Hora de Loot"
        description="Las tiendas oficiales de Monterrey sueltan cartas con stock limitado y precio especial. Al llegar a cero el contador, el primero en reclamar se la lleva y la recoge el mismo día."
      />
      {drops.length === 0 ? (
        <EmptyState icon={<Sparkles className="size-10" />} title="No hay drops programados">
          Las tiendas anuncian sus drops con anticipación. ¡Vuelve pronto!
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {drops.map((d) => {
            const live = d.startsAt <= now;
            const pieces = d.items.reduce((s, i) => s + i.totalQuantity, 0);
            const left = d.items.reduce((s, i) => s + Math.max(0, i.totalQuantity - i.claimedQuantity), 0);
            const cheapest = d.items.length ? Math.min(...d.items.map((i) => i.dropPriceCents)) : 0;
            return (
              <Link key={d.id} href={`/loot/${d.store.slug}`} className="group">
                <Panel className="overflow-hidden transition group-hover:border-gold/40">
                  <div className="flex gap-1 p-3 pb-0">
                    {d.items.slice(0, 3).map((i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={i.id} src={i.catalog.imageUrl} alt={i.catalog.name} className="h-28 w-20 rounded-lg object-cover" />
                    ))}
                  </div>
                  <div className="p-3">
                    <p className="text-xs font-semibold text-gold">{d.store.name}</p>
                    <p className="font-semibold">{d.title}</p>
                    <p className="mt-1 text-xs text-white/55">
                      {live ? (
                        <>
                          <span className="font-semibold text-rose-200">¡Abierto!</span> {left}/{pieces} piezas · cierra en <Countdown to={d.endsAt.toISOString()} />
                        </>
                      ) : (
                        <>
                          Abre en <Countdown to={d.startsAt.toISOString()} /> · {pieces} piezas
                        </>
                      )}
                    </p>
                    {cheapest > 0 && <p className="mt-1 text-xs text-white/45">Desde {formatMXN(cheapest)}</p>}
                  </div>
                </Panel>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
