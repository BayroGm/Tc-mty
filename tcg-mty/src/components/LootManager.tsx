"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Copy, Loader2, Plus, Rocket, Trash2, X } from "lucide-react";
import { addItemToLoot, cancelLoot, publishLoot, removeItemFromLoot, saveLootEvent, type LootActionResult } from "@/lib/loot-actions";
import { formatMXN } from "@/lib/config";
import { StatusBadge } from "@/components/CardBadges";
import { Panel, btn, input } from "@/components/ui";

type InventoryItem = { id: string; name: string; setCode: string; condition: string; finish: string; language: string; quantity: number; priceCents: number };
type EventItem = { id: string; name: string; setCode: string; imageUrl: string; dropPriceCents: number; total: number; claimed: number; sold: number };
type EventClaim = { id: string; status: string; cardName: string; buyer: string; priceCents: number; expiresAt: string; orderCode: string | null; orderStatus: string | null; pickupCode: string | null };
type LootEventView = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  status: string;
  startsAt: string;
  endsAt: string;
  maxItemsPerUser: number;
  earlyAccessSeconds: number;
  items: EventItem[];
  claims: EventClaim[];
};

const fmt = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Monterrey" });

function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function useAction() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LootActionResult | null>(null);
  const run = (fn: () => Promise<LootActionResult>, onOk?: (r: LootActionResult) => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) onOk?.(r);
    });
  return { pending, result, run };
}

function Feedback({ result }: { result: LootActionResult | null }) {
  if (!result) return null;
  return <p className={`mt-2 text-sm ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>{result.message}</p>;
}

function EventForm({ storeSlug, event, onDone }: { storeSlug: string | null; event?: LootEventView; onDone?: () => void }) {
  const { pending, result, run } = useAction();
  const [title, setTitle] = useState(event?.title ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [imageUrl, setImageUrl] = useState(event?.imageUrl ?? "");
  const [startsAt, setStartsAt] = useState(event ? toLocalInput(event.startsAt) : "");
  const [endsAt, setEndsAt] = useState(event ? toLocalInput(event.endsAt) : "");
  const [max, setMax] = useState(String(event?.maxItemsPerUser ?? 1));
  const [early, setEarly] = useState(String(event?.earlyAccessSeconds ?? 60));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveLootEvent(storeSlug, event?.id ?? null, {
              title,
              description,
              imageUrl,
              startsAt: startsAt ? new Date(startsAt).toISOString() : "",
              endsAt: endsAt ? new Date(endsAt).toISOString() : "",
              maxItemsPerUser: Number(max),
              earlyAccessSeconds: Number(early),
            }),
          () => {
            if (!event) {
              setTitle("");
              setDescription("");
              setImageUrl("");
              setStartsAt("");
              setEndsAt("");
            }
            onDone?.();
          },
        );
      }}
      className="grid gap-3 sm:grid-cols-2"
    >
      <label className="text-xs text-white/55 sm:col-span-2">
        Título del drop
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={90} placeholder="Ej. Viernes de Loot: Modern Horizons" className={`${input} mt-1`} />
      </label>
      <label className="text-xs text-white/55">
        Apertura
        <input type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={`${input} mt-1`} />
      </label>
      <label className="text-xs text-white/55">
        Cierre
        <input type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={`${input} mt-1`} />
      </label>
      <label className="text-xs text-white/55">
        Máximo de piezas por persona
        <input type="number" min={1} max={10} required value={max} onChange={(e) => setMax(e.target.value)} className={`${input} mt-1`} />
      </label>
      <label className="text-xs text-white/55">
        Acceso anticipado VIP (segundos)
        <input type="number" min={0} max={600} step={15} required value={early} onChange={(e) => setEarly(e.target.value)} className={`${input} mt-1`} />
        <span className="mt-1 block text-[10px] text-white/40">Loot Hunters, MTY Legends y nivel 5+ pueden reclamar antes. 0 lo desactiva.</span>
      </label>
      <label className="text-xs text-white/55">
        Imagen para WhatsApp (https, opcional)
        <input type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="Se usa la primera carta si lo dejas vacío" className={`${input} mt-1`} />
      </label>
      <label className="text-xs text-white/55 sm:col-span-2">
        Descripción
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} rows={2} className={`${input} mt-1`} />
      </label>
      <div className="sm:col-span-2">
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} {event ? "Guardar cambios" : "Crear drop"}
        </button>
        <Feedback result={result} />
      </div>
    </form>
  );
}

function AddItemForm({ storeSlug, eventId, inventory }: { storeSlug: string | null; eventId: string; inventory: InventoryItem[] }) {
  const { pending, result, run } = useAction();
  const [listingId, setListingId] = useState(inventory[0]?.id ?? "");
  const [quantity, setQuantity] = useState("1");
  const [price, setPrice] = useState("");
  const current = inventory.find((i) => i.id === listingId);
  if (inventory.length === 0) return <p className="text-xs text-white/45">No hay inventario oficial disponible. Importa un CSV en el portal.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addItemToLoot(storeSlug, eventId, { listingId, quantity: Number(quantity), dropPricePesos: Number(price) }), () => setPrice(""));
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <label className="min-w-56 flex-1 text-xs text-white/55">
        Carta del inventario
        <select value={listingId} onChange={(e) => setListingId(e.target.value)} className={`${input} mt-1`}>
          {inventory.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.setCode.toUpperCase()}) {i.condition} {i.language} {i.finish === "FOIL" ? "Foil" : ""} · {formatMXN(i.priceCents)} · {i.quantity} disp.
            </option>
          ))}
        </select>
      </label>
      <label className="w-20 text-xs text-white/55">
        Piezas
        <input type="number" min={1} max={current?.quantity ?? 1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${input} mt-1`} />
      </label>
      <label className="w-28 text-xs text-white/55">
        Precio drop ($)
        <input type="number" min={10} step="1" required value={price} onChange={(e) => setPrice(e.target.value)} placeholder={current ? String(Math.round(current.priceCents / 100)) : ""} className={`${input} mt-1`} />
      </label>
      <button type="submit" disabled={pending} className={btn.secondary}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Agregar
      </button>
      <div className="w-full">
        <Feedback result={result} />
      </div>
    </form>
  );
}

function EventCard({ storeSlug, event, inventory, shareUrl }: { storeSlug: string | null; event: LootEventView; inventory: InventoryItem[]; shareUrl: string }) {
  const { pending, result, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const started = new Date(event.startsAt).getTime() <= openedAt;
  const editable = event.status === "DRAFT" || (event.status === "ACTIVE" && !started);
  const claimed = event.items.reduce((s, i) => s + i.claimed, 0);
  const total = event.items.reduce((s, i) => s + i.total, 0);

  return (
    <Panel className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <StatusBadge status={event.status} />
            <p className="font-semibold">{event.title}</p>
          </div>
          <p className="mt-1 text-xs text-white/50">
            {fmt.format(new Date(event.startsAt))} → {fmt.format(new Date(event.endsAt))} · máx. {event.maxItemsPerUser} por persona{event.earlyAccessSeconds ? ` · VIP ${event.earlyAccessSeconds} s antes` : ""} · {claimed}/{total} reclamadas
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {event.status === "ACTIVE" && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(shareUrl).then(() => setCopied(true));
              }}
              className={btn.secondary}
            >
              <Copy className="size-4" /> {copied ? "¡Copiado!" : "Copiar enlace"}
            </button>
          )}
          {event.status === "DRAFT" && (
            <button type="button" disabled={pending} onClick={() => run(() => publishLoot(storeSlug, event.id))} className={btn.primary}>
              <Rocket className="size-4" /> Publicar
            </button>
          )}
          {editable && (
            <button type="button" onClick={() => setEditing((v) => !v)} className={btn.ghost}>
              {editing ? "Cerrar" : "Editar"}
            </button>
          )}
          {(event.status === "DRAFT" || event.status === "ACTIVE") && claimed === 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm("¿Cancelar el drop? El stock regresa al inventario.")) run(() => cancelLoot(storeSlug, event.id));
              }}
              className={`${btn.ghost} text-rose-300`}
            >
              <X className="size-4" /> Cancelar
            </button>
          )}
        </div>
      </div>
      {event.status === "ACTIVE" && (
        <p className="mt-2 font-mono text-xs text-gold/80">
          <Link href={shareUrl.replace(/^https?:\/\/[^/]+/, "")} className="hover:underline">
            {shareUrl}
          </Link>
        </p>
      )}
      <Feedback result={result} />

      {editing && (
        <div className="mt-4 border-t border-line pt-4">
          <EventForm storeSlug={storeSlug} event={event} onDone={() => setEditing(false)} />
        </div>
      )}

      <ul className="mt-4 divide-y divide-line">
        {event.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={i.imageUrl} alt="" className="h-12 w-9 rounded object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{i.name}</p>
              <p className="text-[11px] text-white/45">
                {i.setCode.toUpperCase()} · drop {formatMXN(i.dropPriceCents)} · {i.claimed}/{i.total} reclamadas · {i.sold} pagadas
              </p>
            </div>
            {editable && i.claimed === 0 && (
              <button type="button" aria-label="Quitar" disabled={pending} onClick={() => run(() => removeItemFromLoot(storeSlug, i.id))} className={btn.ghost}>
                <Trash2 className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <div className="mt-3 border-t border-line pt-3">
          <AddItemForm storeSlug={storeSlug} eventId={event.id} inventory={inventory} />
        </div>
      )}

      {event.claims.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <p className="mb-2 text-xs font-semibold tracking-wider text-white/40 uppercase">Reclamos</p>
          <ul className="space-y-1.5 text-sm">
            {event.claims.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {c.cardName} · <span className="text-white/60">{c.buyer}</span> · {formatMXN(c.priceCents)}
                </span>
                <span className="flex items-center gap-2">
                  {c.status === "PAID" && c.pickupCode ? (
                    <Link href={`/mostrador?code=${c.pickupCode}`} className="text-xs text-gold hover:underline">
                      {c.orderCode} · entregar
                    </Link>
                  ) : (
                    <span className="text-[11px] text-white/45">paga antes de {new Intl.DateTimeFormat("es-MX", { timeStyle: "short", timeZone: "America/Monterrey" }).format(new Date(c.expiresAt))}</span>
                  )}
                  <StatusBadge status={c.orderStatus ?? c.status} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}

export function LootManager({ storeSlug, shareUrl, inventory, events }: { storeSlug: string | null; shareUrl: string; inventory: InventoryItem[]; events: LootEventView[] }) {
  return (
    <div className="space-y-5">
      <Panel className="p-4">
        <p className="mb-3 text-xs font-semibold tracking-wider text-white/40 uppercase">Programar nuevo drop</p>
        <EventForm storeSlug={storeSlug} />
      </Panel>
      {events.map((e) => (
        <EventCard key={e.id} storeSlug={storeSlug} event={e} inventory={inventory} shareUrl={shareUrl} />
      ))}
    </div>
  );
}
