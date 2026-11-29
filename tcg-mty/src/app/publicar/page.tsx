import { Suspense } from "react";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { formatBps } from "@/lib/config";
import { PageHeader, PageSkeleton } from "@/components/ui";
import { PublishForm } from "@/components/PublishForm";

export default function PublishPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Publish />
    </Suspense>
  );
}

async function Publish() {
  const [user, stores, settings] = await Promise.all([getCurrentUser(), db.store.findMany({ orderBy: { name: "asc" } }), getSettings()]);
  return (
    <div>
      <PageHeader
        eyebrow={`Publicando como ${user.name}`}
        title="Publicar carta"
        description={`Elige el juego, busca la carta en el catálogo y fija tu precio en MXN o indexado al precio USD de referencia (1 USD = $${settings.usdToMxnRate.toFixed(2)} MXN). Comisión al vender: ${formatBps(settings.escrowFeeBps)}.`}
      />
      <PublishForm
        rate={settings.usdToMxnRate}
        feeBps={settings.escrowFeeBps}
        stores={stores.map((s) => ({ id: s.id, name: s.name, zone: s.zone }))}
      />
    </div>
  );
}
