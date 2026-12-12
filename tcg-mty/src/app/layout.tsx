import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AppNav } from "@/components/AppNav";
import { RoleNav } from "@/components/RoleNav";
import { UserBar } from "@/components/UserBar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TCG MTY · Marketplace de cartas en Monterrey",
  description: "Compra, vende e intercambia cartas TCG en Monterrey con Escrow y entrega en tiendas afiliadas.",
  applicationName: "TCG MTY",
  appleWebApp: { capable: true, title: "TCG MTY", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#07080d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-MX" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <Suspense fallback={<div className="h-12 border-b border-line bg-ink/80" />}>
          <UserBar />
        </Suspense>
        <div className="mx-auto flex w-full max-w-7xl">
          <Suspense fallback={<AppNav role={null} />}>
            <RoleNav />
          </Suspense>
          <main className="min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-10 lg:pb-12">{children}</main>
        </div>
      </body>
    </html>
  );
}
