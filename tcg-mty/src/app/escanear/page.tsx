import { Suspense } from "react";
import type { Metadata } from "next";
import { getOptionalUser, hasRole, COUNTER_ROLES } from "@/lib/session";
import { ScanRouter } from "@/components/qr/ScanRouter";
import { PageHeader, PageSkeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Escanear QR · TCG MTY" };

export default function ScanPage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        eyebrow="Escáner"
        title="Escanear QR"
        description="Apunta a un QR de pago en mesa, a la carpeta de otro jugador o a un ticket de depósito o retiro. Sin escribir códigos."
      />
      <Suspense fallback={<PageSkeleton />}>
        <Scanner />
      </Suspense>
    </div>
  );
}

async function Scanner() {
  const user = await getOptionalUser();
  return <ScanRouter staff={user !== null && hasRole(user, COUNTER_ROLES)} />;
}
