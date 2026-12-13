import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import { RetryButton } from "@/components/pwa/RetryButton";

export const metadata: Metadata = { title: "Sin conexión · TCG MTY", robots: { index: false } };

/** Precached by the service worker and served when a navigation fails without network. */
export default function OfflinePage() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-16 text-center">
      <span className="grid size-20 place-items-center rounded-3xl border border-line bg-panel">
        <WifiOff className="size-9 text-gold" />
      </span>
      <h1 className="mt-6 text-2xl font-bold tracking-tight">Estás sin conexión</h1>
      <p className="mt-2 text-sm text-white/60">
        No pudimos cargar esta página. Revisa tus datos o el Wi-Fi de la tienda. Tus pedidos, PINs y saldo siguen seguros en tu cuenta.
      </p>
      <ul className="mt-5 space-y-1.5 text-left text-xs text-white/50">
        <li>• Los códigos QR de retiro que ya abriste siguen visibles en esa pestaña.</li>
        <li>• Pagos, pujas y reclamos de Loot necesitan conexión para ser atómicos.</li>
        <li>• Al volver la señal, la app se actualiza sola.</li>
      </ul>
      <RetryButton />
    </div>
  );
}
