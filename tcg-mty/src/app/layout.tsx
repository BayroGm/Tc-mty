import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { AppNav } from "@/components/AppNav";
import { RoleNav } from "@/components/RoleNav";
import { UserBar } from "@/components/UserBar";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

const appUrl = (process.env.APP_URL ?? process.env.AUTH_URL ?? "https://tcgmty.mx").replace(/\/$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: "TCG MTY · Marketplace de cartas en Monterrey",
  description: "Compra, vende e intercambia cartas TCG en Monterrey con Escrow y entrega en tiendas afiliadas.",
  applicationName: "TCG MTY",
  appleWebApp: { capable: true, title: "TCG MTY", statusBarStyle: "black-translucent", startupImage: [{ url: "/icons/icon-512.png" }] },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icons/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  other: { "mobile-web-app-capable": "yes", "msapplication-TileColor": "#07080d" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#07080d" },
    { media: "(prefers-color-scheme: light)", color: "#07080d" },
  ],
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-MX" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <ServiceWorkerRegister />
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
