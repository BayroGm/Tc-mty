import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TCG MTY",
    short_name: "TCG MTY",
    description: "Marketplace P2P de Trading Card Games en Monterrey con Escrow y entrega en tienda.",
    start_url: "/",
    display: "standalone",
    background_color: "#07080d",
    theme_color: "#07080d",
    lang: "es-MX",
    icons: [{ src: "/favicon.ico", sizes: "any", type: "image/x-icon" }],
  };
}
