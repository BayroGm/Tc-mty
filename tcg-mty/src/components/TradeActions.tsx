"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Ban, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import { formatMXN } from "@/lib/config";
import { TradeBuilder, type TradeListingOption } from "@/components/TradeBuilder";
import { Panel, btn } from "@/components/ui";

type BuilderProps = {
  mySide: "INITIATOR" | "COUNTERPARTY";
  counterparty: { id: string; name: string };
  myListings: TradeListingOption[];
  theirListings: TradeListingOption[];
  initialMine: Record<string, number>;
  initialTheirs: Record<string, number>;
  initialMyPayCents: number;
  stores: { id: string; name: string; zone: string }[];
  storeId: string;
  feeCents: number;
  balanceCents: number;
  maxCashCents: number;
};

export function TradeActions({
  tradeId,
  revision,
  canRespond,
  canWithdraw,
  commitCents,
  builder,
}: {
  tradeId: string;
  revision: number;
  canRespond: boolean;
  canWithdraw: boolean;
  commitCents: number;
  builder: BuilderProps;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [countering, setCountering] = useState(false);
  const [confirmAccept, setConfirmAccept] = useState(false);

  function call(path: "accept" | "reject" | "cancel") {
    setFeedback(null);
    startTransition(async () => {
      const res = await apiRequest<{ message: string }>(`/api/trades/${tradeId}/${path}`, { body: path === "accept" ? { expectedRevision: revision } : {} });
      setFeedback(res.ok ? { ok: true, message: res.data.message } : { ok: false, message: res.message });
      setConfirmAccept(false);
      if (res.ok) router.refresh();
    });
  }

  if (countering) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-semibold">Ajusta cartas o efectivo y envía tu contraoferta</p>
        <TradeBuilder
          mode="counter"
          tradeId={tradeId}
          revision={revision}
          mySide={builder.mySide}
          counterparty={builder.counterparty}
          myListings={builder.myListings}
          theirListings={builder.theirListings}
          initialMine={builder.initialMine}
          initialTheirs={builder.initialTheirs}
          initialMyPayCents={builder.initialMyPayCents}
          stores={builder.stores}
          initialStoreId={builder.storeId}
          feeCents={builder.feeCents}
          balanceCents={builder.balanceCents}
          maxCashCents={builder.maxCashCents}
          onCancel={() => setCountering(false)}
        />
      </div>
    );
  }

  return (
    <Panel className="p-4">
      {canRespond && (
        <>
          <p className="mb-3 text-sm text-white/65">Es tu turno. Al aceptar se bloquean las cartas de ambos y se retienen {commitCents > 0 ? `${formatMXN(commitCents)} de tu Wallet` : "las comisiones"}.</p>
          {confirmAccept ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => call("accept")} className={btn.primary}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />} Confirmar y aceptar
              </button>
              <button type="button" onClick={() => setConfirmAccept(false)} className={btn.ghost}>
                Revisar de nuevo
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => setConfirmAccept(true)} className={btn.primary}>
                <CheckCircle2 className="size-4" /> Aceptar
              </button>
              <button type="button" disabled={pending} onClick={() => setCountering(true)} className={btn.secondary}>
                <ArrowLeftRight className="size-4" /> Contraofertar
              </button>
              <button type="button" disabled={pending} onClick={() => call("reject")} className={`${btn.ghost} text-rose-200`}>
                {pending ? <Loader2 className="size-4 animate-spin" /> : <XCircle className="size-4" />} Rechazar
              </button>
            </div>
          )}
        </>
      )}
      {canWithdraw && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-white/60">Esperando respuesta de {builder.counterparty.name}.</p>
          <button type="button" disabled={pending} onClick={() => call("cancel")} className={btn.ghost}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Ban className="size-4" />} Retirar propuesta
          </button>
        </div>
      )}
      {feedback && <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${feedback.ok ? "bg-emerald-400/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>{feedback.message}</p>}
    </Panel>
  );
}
