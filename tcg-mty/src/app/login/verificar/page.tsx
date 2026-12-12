import Link from "next/link";
import { MailCheck } from "lucide-react";
import { Panel } from "@/components/ui";

export default function VerifyRequestPage() {
  return (
    <div className="mx-auto max-w-sm pt-10 text-center">
      <Panel className="p-6">
        <MailCheck className="mx-auto mb-3 size-12 text-gold" />
        <h1 className="text-xl font-bold">Revisa tu correo</h1>
        <p className="mt-2 text-sm text-white/60">Te enviamos un enlace de acceso. Vence en 15 minutos y solo funciona una vez.</p>
        <Link href="/login" className="mt-5 inline-block text-sm text-gold hover:underline">
          Usar otro método
        </Link>
      </Panel>
    </div>
  );
}
