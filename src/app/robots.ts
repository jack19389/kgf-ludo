import type { MetadataRoute } from "next";

function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || "https://kgf-ludo.vercel.app";
  return raw.replace(/\/+$/, "");
}

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/rules",
          "/register",
          "/support",
          "/images/",
          "/favicon.ico",
          "/apple-touch-icon.png",
          "/manifest.webmanifest",
        ],
        disallow: [
          "/admin/",
          "/api/",
          "/dashboard/",
          "/wallet/",
          "/matches/",
          "/profile/",
          "/referrals/",
          "/notifications/",
          "/announcements/",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
