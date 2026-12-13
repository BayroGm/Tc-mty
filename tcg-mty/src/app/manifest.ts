import type { MetadataRoute } from "next";

/** Served at /manifest.webmanifest and linked automatically from every page. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "TCG MTY · Cartas en Monterrey",
    short_name: "TCG MTY",
    description: "Marketplace P2P de Trading Card Games en Monterrey: Escrow, entrega en tiendas, subastas, Hora de Loot, bounties e intercambios.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#07080d",
    theme_color: "#07080d",
    lang: "es-MX",
    dir: "ltr",
    categories: ["shopping", "games", "entertainment"],
    prefer_related_applications: false,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Escanear QR", short_name: "Escanear", url: "/escanear?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Hora de Loot", short_name: "Loot", url: "/loot?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Mis pedidos", short_name: "Pedidos", url: "/pedidos?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Wallet", short_name: "Wallet", url: "/wallet?source=pwa", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
