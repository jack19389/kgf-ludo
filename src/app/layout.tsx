import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { AuthProvider } from "@/providers/AuthProvider";
import { SettingsProvider } from "@/providers/SettingsProvider";
import { GameModeProvider } from "@/providers/GameModeProvider";

const inter = Inter({ subsets: ["latin"] });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f0f13",
};

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://kgf-ludo.vercel.app").replace(/\/+$/, "");
const googleVerification =
  process.env.GOOGLE_SITE_VERIFICATION || process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "KGF Ludo",
  title: "KGF Ludo - Premium Ludo Platform",
  description: "Play Ludo Classic & 1 Kill / 1 Goti Ludo online on KGF Ludo, win real coins, and enjoy fast secure withdrawals.",
  keywords: ["KGF Ludo", "Ludo Classic", "1 Kill Ludo", "1 Goti Ludo", "Online Ludo"],
  openGraph: {
    title: "KGF Ludo - Premium Ludo Platform",
    description: "Play Ludo Classic & 1 Kill / 1 Goti Ludo online on KGF Ludo.",
    url: siteUrl,
    siteName: "KGF Ludo",
    type: "website",
    images: [
      {
        url: "/images/kgf-ludo-logo.png",
        width: 1024,
        height: 682,
        alt: "KGF Ludo Official Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "KGF Ludo - Premium Ludo Platform",
    description: "Play Ludo Classic & 1 Kill / 1 Goti Ludo online on KGF Ludo.",
    images: ["/images/kgf-ludo-logo.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48", type: "image/x-icon" },
      { url: "/images/kgf-ludo-icon-96.png", sizes: "96x96", type: "image/png" },
      { url: "/images/kgf-ludo-icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    shortcut: ["/favicon.ico"],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
  ...(googleVerification
    ? {
      verification: {
        google: googleVerification,
      },
    }
    : {}),
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "KGF Ludo",
  },
};

import MaintenanceGuard from "@/components/MaintenanceGuard";
import AuthenticatedMatchWatcher from "@/components/AuthenticatedMatchWatcher";
import SingleToastLimiter from "@/components/SingleToastLimiter";

const WEBSITE_JSON_LD = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "KGF Ludo",
      alternateName: ["KGF LUDO", "kgf-ludo"],
      url: `${siteUrl}/`,
    },
    {
      "@type": "Organization",
      name: "KGF Ludo",
      url: `${siteUrl}/`,
      logo: `${siteUrl}/images/kgf-ludo-icon.png`,
    },
  ],
});

const PREPAINT_GAME_MODE_SCRIPT = `
(function(){
  try {
    var params = new URLSearchParams(window.location.search);
    var urlMode = params.get('mode');
    var saved = window.localStorage.getItem('kgf_ludo_active_game_mode');
    var mode = (urlMode === 'ONE_KILL' || urlMode === 'CLASSIC') ? urlMode : (saved === 'ONE_KILL' || saved === 'CLASSIC') ? saved : 'CLASSIC';
    var root = document.documentElement;
    if (mode === 'ONE_KILL') {
      root.classList.remove('ludo-classic-theme');
      root.classList.add('ludo-1kill-theme', 'ludo-one-kill-theme');
    } else {
      root.classList.remove('ludo-1kill-theme', 'ludo-one-kill-theme');
      root.classList.add('ludo-classic-theme');
    }
    root.dataset.gameMode = mode;
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <meta name="text-scale" content="scale" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: WEBSITE_JSON_LD }}
        />
        <script dangerouslySetInnerHTML={{ __html: PREPAINT_GAME_MODE_SCRIPT }} />
      </head>
      <body className={`${inter.className} kgf-app-shell text-white min-h-dvh`}>
        <AuthProvider>
          <SettingsProvider>
            <GameModeProvider>
              <AuthenticatedMatchWatcher />
              <MaintenanceGuard>
                {children}
              </MaintenanceGuard>
              <SingleToastLimiter limit={1} />
              <Toaster
                position="top-center"
                toastOptions={{
                  duration: 3500,
                  style: {
                    background: '#1a1a24',
                    color: '#fff',
                    border: '1px solid rgba(255,255,255,0.1)'
                  }
                }}
              />
            </GameModeProvider>
          </SettingsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
