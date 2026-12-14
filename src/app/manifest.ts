import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KGF Ludo",
    short_name: "KGF Ludo",
    description:
      "Play Ludo Classic & 1 Kill / 1 Goti Ludo online on KGF Ludo, win real coins, and enjoy fast secure withdrawals.",
    start_url: "/",
    display: "standalone",
    background_color: "#0f0f13",
    theme_color: "#0f0f13",
    icons: [
      {
        src: "/images/kgf-ludo-icon-96.png",
        sizes: "96x96",
        type: "image/png",
      },
      {
        src: "/images/kgf-ludo-icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/images/kgf-ludo-icon.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
