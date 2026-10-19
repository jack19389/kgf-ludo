import "./globals.css";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "react-hot-toast";
import { AuthProvider } from "@/providers/AuthProvider";
import { SettingsProvider } from "@/providers/SettingsProvider";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "LUDOX - Premium Ludo Platform",
  description: "Play Ludo, win real coins, and experience premium gaming.",
};

import MaintenanceGuard from "@/components/MaintenanceGuard";
import LiveMatchWatcher from "@/components/LiveMatchWatcher";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.className} bg-[#0f0f13] text-white min-h-screen`}>
        <AuthProvider>
          <SettingsProvider>
            <LiveMatchWatcher />
            <MaintenanceGuard>
              {children}
            </MaintenanceGuard>
            <Toaster 
              position="top-center" 
              toastOptions={{
                style: {
                  background: '#1a1a24',
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,0.1)'
                }
              }} 
            />
          </SettingsProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
