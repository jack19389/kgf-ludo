export type ClientDevicePlatform = "android" | "ios" | "desktop";

export type SupportedUpiAppId =
  | "gpay"
  | "phonepe"
  | "paytm"
  | "bhim"
  | "cred"
  | "amazonpay";

export type AppAvailabilityStatus = "confirmed" | "try_open" | "unavailable";

export interface UpiAppDefinition {
  id: SupportedUpiAppId;
  name: string;
  shortLabel: string;
  androidPackage: string;
  paymentRequestMethod?: string;
  iosSchemeBase: string;
  iosFallbackSchemeBase?: string;
  accentColor: string;
}

export interface UpiUriParams {
  pa: string;
  pn: string;
  am: string;
  tr: string;
  tn: string;
  cu: string;
}

export interface NativeUpiBridgeResult {
  hasBridge: boolean;
  installedAppIds: SupportedUpiAppId[];
}

export interface ResolvedUpiAppOption {
  app: UpiAppDefinition;
  status: Exclude<AppAvailabilityStatus, "unavailable">;
  launchUrl: string;
  actionLabel: string;
  badgeLabel: string;
}

/**
 * Official NPCI-compatible UPI payment apps and verified platform identifiers.
 * WhatsApp is intentionally omitted and never auto-opened.
 */
export const UPI_APP_CATALOG: readonly UpiAppDefinition[] = [
  {
    id: "gpay",
    name: "Google Pay",
    shortLabel: "GPay",
    androidPackage: "com.google.android.apps.nbu.paisa.user",
    paymentRequestMethod: "https://tez.google.com/pay",
    iosSchemeBase: "gpay://upi/pay",
    iosFallbackSchemeBase: "tez://upi/pay",
    accentColor: "#4285F4",
  },
  {
    id: "phonepe",
    name: "PhonePe",
    shortLabel: "PhonePe",
    androidPackage: "com.phonepe.app",
    paymentRequestMethod: "https://phonepe.com/pay",
    iosSchemeBase: "phonepe://pay",
    accentColor: "#5F259F",
  },
  {
    id: "paytm",
    name: "Paytm",
    shortLabel: "Paytm",
    androidPackage: "net.one97.paytm",
    iosSchemeBase: "paytmmp://pay",
    accentColor: "#00BAF2",
  },
  {
    id: "bhim",
    name: "BHIM",
    shortLabel: "BHIM UPI",
    androidPackage: "in.org.npci.upiapp",
    iosSchemeBase: "bhim://upi/pay",
    accentColor: "#F37021",
  },
  {
    id: "cred",
    name: "CRED",
    shortLabel: "CRED Pay",
    androidPackage: "com.dreamplug.androidapp",
    iosSchemeBase: "cred://pay",
    accentColor: "#FFFFFF",
  },
  {
    id: "amazonpay",
    name: "Amazon Pay",
    shortLabel: "Amazon Pay",
    androidPackage: "in.amazon.mShop.android.shopping",
    iosSchemeBase: "amazonpay://pay",
    accentColor: "#FF9900",
  },
] as const;

export const ANDROID_CHROME_PR_CACHE_KEY = "kgf_upi_pr_probe_v1";
export const UPI_CONFIRMED_APPS_KEY = "kgf_upi_confirmed_apps_v1";
export const UPI_UNAVAILABLE_APPS_KEY = "kgf_upi_unavailable_apps_v1";

/**
 * Classifies client platform from user agent and touch capabilities.
 * Handles iPadOS reporting "Macintosh" in Safari by inspecting maxTouchPoints.
 */
export function detectClientPlatform(
  userAgent: string = "",
  platform: string = "",
  maxTouchPoints: number = 0
): ClientDevicePlatform {
  const ua = String(userAgent || "");
  if (/android/i.test(ua)) {
    return "android";
  }

  const isLegacyIos = /iPad|iPhone|iPod/.test(ua);
  const isIpadOs =
    (/Macintosh/i.test(ua) || /MacIntel/i.test(platform)) && maxTouchPoints > 1;

  if (isLegacyIos || isIpadOs) {
    return "ios";
  }

  return "desktop";
}

/**
 * Detects whether current Android UA uses Chromium intent:// handling.
 */
export function isChromiumAndroidBrowser(userAgent: string = ""): boolean {
  return /android/i.test(userAgent) && /chrome|chromium|crios|edga|samsungbrowser|opr\//i.test(userAgent);
}

/**
 * Extracts and normalizes NPCI UPI parameters from a `upi://pay?...` URI.
 */
export function parseUpiUriParams(upiString?: string | null): UpiUriParams | null {
  if (!upiString || typeof upiString !== "string") return null;
  const trimmed = upiString.trim();
  if (!trimmed.toLowerCase().startsWith("upi://")) return null;

  const queryIndex = trimmed.indexOf("?");
  if (queryIndex === -1) return null;

  const params = new URLSearchParams(trimmed.slice(queryIndex + 1));
  const pa = (params.get("pa") || "").trim();
  if (!pa) return null;

  return {
    pa,
    pn: (params.get("pn") || "KGF LUDO").trim(),
    am: (params.get("am") || "").trim(),
    tr: (params.get("tr") || "").trim(),
    tn: (params.get("tn") || "Wallet_Deposit").trim(),
    cu: (params.get("cu") || "INR").trim() || "INR",
  };
}

/**
 * Extracts Payee VPA / UPI ID from payment details or raw UPI string.
 */
export function extractUpiId(
  upiString?: string | null,
  explicitUpiId?: string | null
): string {
  if (explicitUpiId && typeof explicitUpiId === "string" && explicitUpiId.trim()) {
    return explicitUpiId.trim();
  }
  const parsed = parseUpiUriParams(upiString);
  return parsed?.pa || "";
}

/**
 * Builds canonical NPCI UPI query string preserving exact fractional amounts and order ref.
 */
export function buildUpiQueryString(params: UpiUriParams): string {
  const qs = new URLSearchParams();
  qs.set("pa", params.pa);
  qs.set("pn", params.pn);
  if (params.am) qs.set("am", params.am);
  if (params.tr) qs.set("tr", params.tr);
  if (params.tn) qs.set("tn", params.tn);
  qs.set("cu", params.cu || "INR");
  return qs.toString();
}

/**
 * Builds generic OS-filtered UPI chooser URI (`upi://pay?...`).
 * Android renders ONLY installed apps capable of handling `upi://pay`.
 */
export function buildGenericUpiIntentUrl(upiString: string): string {
  const parsed = parseUpiUriParams(upiString);
  if (!parsed) return "";
  return `upi://pay?${buildUpiQueryString(parsed)}`;
}

/**
 * Builds an app-specific payment launch URI for the target platform.
 * On Android Chromium, uses `intent://pay?...#Intent;scheme=upi;package=...;S.browser_fallback_url=...;end;`
 * so missing apps trigger browser fallback instead of failing silently.
 * On iOS, uses the verified app-specific URL scheme.
 */
export function buildAppSpecificUpiUrl(options: {
  app: UpiAppDefinition;
  upiString: string;
  platform: ClientDevicePlatform;
  useChromeIntent?: boolean;
  fallbackUrl?: string;
}): string {
  const { app, upiString, platform, useChromeIntent = false, fallbackUrl } = options;
  const parsed = parseUpiUriParams(upiString);
  if (!parsed) return "";
  const query = buildUpiQueryString(parsed);

  if (platform === "android") {
    if (useChromeIntent) {
      const encodedFallback = fallbackUrl
        ? `;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)}`
        : "";
      return `intent://pay?${query}#Intent;scheme=upi;package=${app.androidPackage}${encodedFallback};end;`;
    }
    return `upi://pay?${query}`;
  }

  if (platform === "ios") {
    return `${app.iosSchemeBase}?${query}`;
  }

  return "";
}

/**
 * Reads an optional native mobile WebView bridge if KGF Ludo is ever hosted inside
 * an Android (`PackageManager`) or iOS (`canOpenURL`) container.
 */
export function readNativeUpiBridge(globalObj: any = typeof window !== "undefined" ? window : undefined): NativeUpiBridgeResult {
  if (!globalObj) return { hasBridge: false, installedAppIds: [] };

  const normalizeToken = (raw: string): SupportedUpiAppId | null => {
    const val = String(raw || "").trim().toLowerCase();
    for (const app of UPI_APP_CATALOG) {
      const scheme = app.iosSchemeBase.split("://")[0].toLowerCase();
      const fallbackScheme = app.iosFallbackSchemeBase?.split("://")[0].toLowerCase();
      if (
        val === app.id ||
        val === app.androidPackage.toLowerCase() ||
        val === scheme ||
        (fallbackScheme && val === fallbackScheme)
      ) {
        return app.id;
      }
    }
    return null;
  };

  const bridgeCandidates = [
    globalObj.KGFNativeUPI?.getInstalledUpiApps,
    globalObj.KGFNativeUPI?.getInstalledApps,
    globalObj.AndroidUpiBridge?.getInstalledUpiApps,
    globalObj.AndroidBridge?.getInstalledUpiApps,
  ];

  for (const fn of bridgeCandidates) {
    if (typeof fn === "function") {
      try {
        const raw = fn();
        const list: unknown[] = typeof raw === "string" ? JSON.parse(raw) : Array.isArray(raw) ? raw : [];
        const matched = new Set<SupportedUpiAppId>();
        for (const item of list) {
          const id = normalizeToken(String(item ?? ""));
          if (id) matched.add(id);
        }
        return { hasBridge: true, installedAppIds: Array.from(matched) };
      } catch {
        return { hasBridge: true, installedAppIds: [] };
      }
    }
  }

  return { hasBridge: false, installedAppIds: [] };
}

/**
 * Safely probes Chrome Android's PaymentRequest.canMakePayment() for supported manifests,
 * caching results in sessionStorage to avoid Chrome's QuotaExceededError.
 * Never throws or prompts user UI during detection.
 */
export async function probeBrowserPaymentRequestApps(
  upiString: string
): Promise<SupportedUpiAppId[]> {
  if (typeof window === "undefined" || typeof window.PaymentRequest !== "function") {
    return [];
  }

  try {
    const cached = sessionStorage.getItem(ANDROID_CHROME_PR_CACHE_KEY);
    if (cached !== null) {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed as SupportedUpiAppId[];
    }
  } catch {
    // Ignore storage read failures
  }

  const parsedUpi = parseUpiUriParams(upiString);
  const amountValue = parsedUpi?.am || "10.00";
  const detected: SupportedUpiAppId[] = [];

  for (const app of UPI_APP_CATALOG) {
    if (!app.paymentRequestMethod) continue;
    try {
      const req = new window.PaymentRequest(
        [{ supportedMethods: app.paymentRequestMethod }],
        {
          total: {
            label: "KGF Ludo Deposit",
            amount: { currency: "INR", value: amountValue },
          },
        }
      );
      const canPay = await req.canMakePayment();
      if (canPay) {
        detected.push(app.id);
      }
    } catch {
      // Browser rejected unauthenticated manifest or exceeded quota; stop probing silently
      break;
    }
  }

  try {
    sessionStorage.setItem(ANDROID_CHROME_PR_CACHE_KEY, JSON.stringify(detected));
  } catch {
    // Ignore storage quota failures
  }

  return detected;
}

/**
 * Resolves the exact list of UPI app options to display for the current platform
 * without inventing availability on browsers that forbid enumeration.
 */
export function resolveVisibleUpiApps(params: {
  platform: ClientDevicePlatform;
  upiString: string;
  useChromeIntent: boolean;
  fallbackBaseUrl?: string;
  nativeBridge?: NativeUpiBridgeResult;
  confirmedAppIds?: ReadonlySet<SupportedUpiAppId>;
  unavailableAppIds?: ReadonlySet<SupportedUpiAppId>;
}): ResolvedUpiAppOption[] {
  const {
    platform,
    upiString,
    useChromeIntent,
    fallbackBaseUrl,
    nativeBridge,
    confirmedAppIds = new Set<SupportedUpiAppId>(),
    unavailableAppIds = new Set<SupportedUpiAppId>(),
  } = params;

  if (platform === "desktop" || !parseUpiUriParams(upiString)) {
    return [];
  }

  // If a native Android/iOS wrapper bridge is active, display strictly the apps reported by the OS
  if (nativeBridge?.hasBridge) {
    const allowed = new Set(nativeBridge.installedAppIds);
    return UPI_APP_CATALOG.filter(
      (app) => allowed.has(app.id) && !unavailableAppIds.has(app.id)
    ).map((app) => ({
      app,
      status: "confirmed",
      launchUrl: buildAppSpecificUpiUrl({
        app,
        upiString,
        platform,
        useChromeIntent,
      }),
      actionLabel: `Pay with ${app.name}`,
      badgeLabel: "Installed",
    }));
  }

  if (platform === "android") {
    // In a standard Android browser, only render individual app tiles that were actually
    // confirmed via PaymentRequest or prior verified launch on this device; hide unconfirmed
    // apps and rely on the OS-filtered `upi://pay?...` system chooser for full installed listing.
    return UPI_APP_CATALOG.filter(
      (app) => confirmedAppIds.has(app.id) && !unavailableAppIds.has(app.id)
    ).map((app) => {
      let fallbackUrl: string | undefined;
      if (useChromeIntent && fallbackBaseUrl) {
        try {
          const url = new URL(fallbackBaseUrl);
          url.searchParams.set("upi_unavailable", app.id);
          fallbackUrl = url.toString();
        } catch {
          fallbackUrl = undefined;
        }
      }

      return {
        app,
        status: "confirmed",
        launchUrl: buildAppSpecificUpiUrl({
          app,
          upiString,
          platform: "android",
          useChromeIntent,
          fallbackUrl,
        }),
        actionLabel: `Pay with ${app.name}`,
        badgeLabel: "Available",
      };
    });
  }

  // iOS web browsers cannot enumerate installed apps before tapping.
  // Never claim unconfirmed apps are installed — clearly label them "Try opening app",
  // promote any app confirmed during this device's usage, and hide apps known to fail.
  const iosOptions: ResolvedUpiAppOption[] = [];
  for (const app of UPI_APP_CATALOG) {
    if (unavailableAppIds.has(app.id)) continue;
    const isConfirmed = confirmedAppIds.has(app.id);
    iosOptions.push({
      app,
      status: isConfirmed ? "confirmed" : "try_open",
      launchUrl: buildAppSpecificUpiUrl({
        app,
        upiString,
        platform: "ios",
      }),
      actionLabel: isConfirmed ? `Open ${app.name}` : `Try opening ${app.name}`,
      badgeLabel: isConfirmed ? "Confirmed" : "Try opening app",
    });
  }

  // Show confirmed apps before unconfirmed ones
  iosOptions.sort((a, b) => {
    if (a.status === b.status) return 0;
    return a.status === "confirmed" ? -1 : 1;
  });

  return iosOptions;
}

/**
 * Formats full manual transfer details for "Copy Payment Details".
 */
export function formatCopyPaymentDetails(params: {
  upiId: string;
  payeeName?: string;
  amount: number | string;
  orderId?: string;
}): string {
  const lines = [
    `UPI ID: ${params.upiId}`,
    `Exact Amount: ₹${params.amount}`,
    `Payee Name: ${params.payeeName || "KGF LUDO"}`,
  ];
  if (params.orderId) {
    lines.push(`Reference: ${params.orderId}`);
  }
  return lines.join("\n");
}
