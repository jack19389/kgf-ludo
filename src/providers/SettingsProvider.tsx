"use client";

import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { doc, getDoc, setDoc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/config";
import toast from "react-hot-toast";

export interface LandingPageSettings {
  heroHeadline: string;
  heroSubhead: string;
  activePlayers: string;
  winnersTicker: string[];
}

import { FeeConfig, DEFAULT_FEE_CONFIG } from "@/lib/utils/fee";

export interface MatchPricingTier {
  id: string;
  entryFee: number;
  pool: number;
  platformFee: number;
}

export type PlatformFeeConfig = FeeConfig;
export const defaultPlatformFeeConfig = DEFAULT_FEE_CONFIG;

export interface PlatformSettings {
  matchPricing: MatchPricingTier[];
  feeConfig?: PlatformFeeConfig;
  announcements: { id: number; text: string; date: string }[];
  maintenanceMode: boolean;
  emergencyFreezes?: {
    platform: boolean;
    coins: boolean;
    matches: boolean;
    payments: boolean;
  };
}

interface SettingsContextType {
  landingSettings: LandingPageSettings;
  updateLandingSettings: (newSettings: LandingPageSettings) => Promise<void>;
  platformSettings: PlatformSettings;
  updatePlatformSettings: (newSettings: PlatformSettings) => Promise<void>;
  loading: boolean;
}

const defaultLandingSettings: LandingPageSettings = {
  heroHeadline: "Play Ludo. <br/> <span class=\"text-transparent bg-clip-text bg-gradient-to-r from-neon-purple to-neon-pink\">Win Real Cash.</span>",
  heroSubhead: "The premium skill-based Ludo platform. 100% Secure, Instant Withdrawals, No Bots.",
  activePlayers: "Over 50,000+ Active Players",
  winnersTicker: [
    "Rahul won 🪙 1,800",
    "Priya won 🪙 9,000",
    "Amit won 🪙 450",
    "Neha won 🪙 3,600",
    "Vikram won 🪙 900"
  ]
};

const defaultPlatformSettings: PlatformSettings = {
  matchPricing: [
    { id: "tier-1", entryFee: 100, pool: 180, platformFee: 20 },
    { id: "tier-2", entryFee: 500, pool: 900, platformFee: 100 },
    { id: "tier-3", entryFee: 1500, pool: 2700, platformFee: 300 },
  ],
  feeConfig: defaultPlatformFeeConfig,
  announcements: [
    { id: 1, text: "🎉 Welcome to LUDOX! Play daily tournaments to win extra prizes.", date: "Just now" }
  ],
  maintenanceMode: false
};

const SettingsContext = createContext<SettingsContextType>({
  landingSettings: defaultLandingSettings,
  updateLandingSettings: async () => {},
  platformSettings: defaultPlatformSettings,
  updatePlatformSettings: async () => {},
  loading: false,
});

export const useSettings = () => useContext(SettingsContext);

export const SettingsProvider = ({ children }: { children: ReactNode }) => {
  const [landingSettings, setLandingSettings] = useState<LandingPageSettings>(defaultLandingSettings);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(defaultPlatformSettings);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const landingRef = doc(db, "settings", "landing_page");
    const platformRef = doc(db, "settings", "platform");
    
    const unsubscribeLanding = onSnapshot(landingRef, (docSnap) => {
      if (docSnap.exists()) {
        setLandingSettings(docSnap.data() as LandingPageSettings);
      }
    }, (error) => console.error(error));

    const unsubscribePlatform = onSnapshot(platformRef, (docSnap) => {
      if (docSnap.exists()) {
        setPlatformSettings(docSnap.data() as PlatformSettings);
      }
      setLoading(false);
    }, (error) => {
      console.error("Firestore platform settings fetch error (Falling back to local):", error);
      setLoading(false);
    });

    return () => {
      unsubscribeLanding();
      unsubscribePlatform();
    };
  }, []);

  const updateLandingSettings = async (newSettings: LandingPageSettings) => {
    // Optimistic UI update
    setLandingSettings(newSettings);

    if (db) {
      try {
        const settingsRef = doc(db, "settings", "landing_page");
        await setDoc(settingsRef, newSettings);
        toast.success("Settings saved to database!");
      } catch (error) {
        console.error("Error saving to Firebase:", error);
        toast.error("Failed to save to database. Running locally.");
      }
    }
  };

  const updatePlatformSettings = async (newSettings: PlatformSettings) => {
    setPlatformSettings(newSettings);

    if (db) {
      try {
        const settingsRef = doc(db, "settings", "platform");
        await setDoc(settingsRef, newSettings);
        toast.success("Platform settings saved to database!");
      } catch (error) {
        console.error("Error saving to Firebase:", error);
        toast.error("Failed to save to database. Running locally.");
      }
    }
  };

  return (
    <SettingsContext.Provider value={{ 
      landingSettings, 
      updateLandingSettings, 
      platformSettings, 
      updatePlatformSettings, 
      loading 
    }}>
      {children}
    </SettingsContext.Provider>
  );
};
