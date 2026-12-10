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
import { ReferralSettings, DEFAULT_REFERRAL_SETTINGS } from "@/lib/referral/types";
import {
  DEFAULT_TELEGRAM_SUPPORT_URL,
  getTelegramHandle,
  normalizeTelegramUrl,
} from "@/lib/utils/telegram";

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
  resultVerification?: {
    autoSettleMode: 'ADMIN_REVIEW' | 'AUTO_SETTLE';
  };
  announcements: { id: number; text: string; date: string }[];
  maintenanceMode: boolean;
  supportTelegramUrl?: string;
  supportEmail?: string;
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
  referralSettings: ReferralSettings;
  telegramSupportUrl: string;
  telegramHandle: string;
  supportEmail: string;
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
  resultVerification: {
    autoSettleMode: 'ADMIN_REVIEW',
  },
  announcements: [
    { id: 1, text: "🎉 Welcome to KGF Ludo! Play daily tournaments to win extra prizes.", date: "Just now" }
  ],
  maintenanceMode: false
};

const SettingsContext = createContext<SettingsContextType>({
  landingSettings: defaultLandingSettings,
  updateLandingSettings: async () => { },
  platformSettings: defaultPlatformSettings,
  updatePlatformSettings: async () => { },
  referralSettings: DEFAULT_REFERRAL_SETTINGS,
  telegramSupportUrl: DEFAULT_TELEGRAM_SUPPORT_URL,
  telegramHandle: getTelegramHandle(DEFAULT_TELEGRAM_SUPPORT_URL),
  supportEmail: "support@kgfludo.com",
  loading: false,
});

export const useSettings = () => useContext(SettingsContext);

export const SettingsProvider = ({ children }: { children: ReactNode }) => {
  const [landingSettings, setLandingSettings] = useState<LandingPageSettings>(defaultLandingSettings);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(defaultPlatformSettings);
  const [referralSettings, setReferralSettings] = useState<ReferralSettings>(DEFAULT_REFERRAL_SETTINGS);
  const [cmsTelegramRaw, setCmsTelegramRaw] = useState<string>("");
  const [cmsSupportEmail, setCmsSupportEmail] = useState<string>("support@kgfludo.com");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!db) {
      setLoading(false);
      return;
    }

    const landingRef = doc(db, "settings", "landing_page");
    const platformRef = doc(db, "settings", "platform");
    const referralRef = doc(db, "settings", "referrals");
    const cmsRef = doc(db, "settings", "cms");

    const unsubscribeLanding = onSnapshot(landingRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setLandingSettings({
          heroHeadline: data.heroHeadline || defaultLandingSettings.heroHeadline,
          heroSubhead: data.heroSubhead || defaultLandingSettings.heroSubhead,
          activePlayers: data.activePlayers || defaultLandingSettings.activePlayers,
          winnersTicker: Array.isArray(data.winnersTicker) && data.winnersTicker.length > 0
            ? data.winnersTicker
            : defaultLandingSettings.winnersTicker
        });
      }
    }, (error) => console.error("Firestore landing settings error:", error));

    const unsubscribePlatform = onSnapshot(platformRef, (docSnap) => {
      if (docSnap.exists()) {
        setPlatformSettings(docSnap.data() as PlatformSettings);
      }
      setLoading(false);
    }, (error) => {
      console.error("Firestore platform settings fetch error (Falling back to local):", error);
      setLoading(false);
    });

    const unsubscribeReferrals = onSnapshot(referralRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setReferralSettings({
          enabled: data.enabled ?? DEFAULT_REFERRAL_SETTINGS.enabled,
          commissionPercentage: typeof data.commissionPercentage === "number"
            ? data.commissionPercentage
            : DEFAULT_REFERRAL_SETTINGS.commissionPercentage,
          minWithdrawal: typeof data.minWithdrawal === "number"
            ? data.minWithdrawal
            : DEFAULT_REFERRAL_SETTINGS.minWithdrawal,
          maxBudget: data.maxBudget,
          updatedAt: data.updatedAt || DEFAULT_REFERRAL_SETTINGS.updatedAt,
          updatedBy: data.updatedBy,
        });
      }
    }, (error) => {
      console.warn("Firestore referral settings fetch error (Falling back to default):", error);
    });

    const unsubscribeCms = onSnapshot(cmsRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (typeof data.telegramUrl === "string") {
          setCmsTelegramRaw(data.telegramUrl);
        }
        if (typeof data.supportEmail === "string" && data.supportEmail.trim()) {
          setCmsSupportEmail(data.supportEmail.trim());
        }
      }
    }, (error) => {
      console.warn("Firestore CMS settings fetch warning:", error);
    });

    return () => {
      unsubscribeLanding();
      unsubscribePlatform();
      unsubscribeReferrals();
      unsubscribeCms();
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
        await setDoc(settingsRef, newSettings, { merge: true });
        toast.success("Platform settings saved to database!");
      } catch (error) {
        console.error("Error saving to Firebase:", error);
        toast.error("Failed to save to database. Running locally.");
      }
    }
  };

  const telegramSupportUrl = normalizeTelegramUrl(
    platformSettings.supportTelegramUrl || cmsTelegramRaw || DEFAULT_TELEGRAM_SUPPORT_URL
  );
  const telegramHandle = getTelegramHandle(telegramSupportUrl);
  const supportEmail = platformSettings.supportEmail || cmsSupportEmail || "support@kgfludo.com";

  return (
    <SettingsContext.Provider value={{
      landingSettings,
      updateLandingSettings,
      platformSettings,
      updatePlatformSettings,
      referralSettings,
      telegramSupportUrl,
      telegramHandle,
      supportEmail,
      loading
    }}>
      {children}
    </SettingsContext.Provider>
  );
};
