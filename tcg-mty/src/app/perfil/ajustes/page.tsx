import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft, FolderOpen, MessageCircle, Smartphone } from "lucide-react";
import { getCurrentUser } from "@/lib/session";
import { whatsappConfigured } from "@/lib/notifications/whatsapp";
import { PublicProfileForm, WhatsAppSettings } from "@/components/SettingsForms";
import { InstallAppButton } from "@/components/pwa/InstallAppButton";
import { PageHeader, PageSkeleton, Panel } from "@/components/ui";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const user = await getCurrentUser();
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/perfil" className="mb-4 inline-flex items-center gap-1.5 text-sm text-white/55 hover:text-white">
        <ArrowLeft className="size-4" /> Mi perfil
      </Link>
      <PageHeader eyebrow="Ajustes" title="Notificaciones y carpeta pública" description="Vincula tu WhatsApp, elige tu usuario público e instala la app en tu celular." />

      <div className="space-y-5">
        <Panel className="p-5">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <MessageCircle className="size-4 text-emerald-300" /> WhatsApp
          </p>
          <WhatsAppSettings phone={user.phone} verified={Boolean(user.phone && user.phoneVerifiedAt)} enabled={user.notifyWhatsApp} configured={whatsappConfigured()} />
        </Panel>

        <Panel className="p-5">
          <p className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <FolderOpen className="size-4 text-gold" /> Carpeta pública
          </p>
          <p className="mb-4 text-xs text-white/50">
            Cualquiera con tu enlace verá tu nivel, insignias, métricas de confianza y tus cartas activas.
            {user.handle && (
              <>
                {" "}
                <Link href={`/@${user.handle}`} className="text-gold underline">
                  Ver /@{user.handle}
                </Link>
              </>
            )}
          </p>
          <PublicProfileForm handle={user.handle ?? ""} tagline={user.tagline} />
        </Panel>

        <Panel className="p-5">
          <p className="mb-1 flex items-center gap-2 text-sm font-semibold">
            <Smartphone className="size-4 text-mana" /> App en tu celular
          </p>
          <p className="mb-3 text-xs text-white/50">Instala TCG MTY en tu pantalla de inicio: abre al instante, funciona sin conexión y escanea QR con la cámara.</p>
          <InstallAppButton />
        </Panel>
      </div>
    </div>
  );
}
