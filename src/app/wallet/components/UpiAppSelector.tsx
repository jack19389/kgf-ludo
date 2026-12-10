"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Info, QrCode, ShieldAlert, Smartphone } from "lucide-react";
import toast from "react-hot-toast";
import {
  buildGenericUpiIntentUrl,
  ClientDevicePlatform,
  detectClientPlatform,
  extractUpiId,
  formatCopyPaymentDetails,
  isChromiumAndroidBrowser,
  NativeUpiBridgeResult,
  probeBrowserPaymentRequestApps,
  readNativeUpiBridge,
  resolveVisibleUpiApps,
  SupportedUpiAppId,
  UPI_APP_CATALOG,
  UPI_CONFIRMED_APPS_KEY,
  UPI_UNAVAILABLE_APPS_KEY,
} from "@/lib/payments/upiApps";
import { UpiAppLogo } from "./UpiAppLogos";

interface UpiAppSelectorProps {
  upiString: string;
  upiId?: string;
  payeeName?: string;
  paymentAmount: number | string;
  orderId?: string;
  onFocusQrCode?: () => void;
}

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none;";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

async function copyTextWithFeedback(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return legacyCopyText(text);
    }
  }
  return legacyCopyText(text);
}

function readStoredAppSet(key: string): Set<SupportedUpiAppId> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    const valid = new Set<SupportedUpiAppId>();
    const allowed = new Set<string>(UPI_APP_CATALOG.map((a) => a.id));
    for (const item of arr) {
      if (typeof item === "string" && allowed.has(item)) {
        valid.add(item as SupportedUpiAppId);
      }
    }
    return valid;
  } catch {
    return new Set();
  }
}

function writeStoredAppSet(key: string, set: ReadonlySet<SupportedUpiAppId>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota failures
  }
}

export default function UpiAppSelector({
  upiString,
  upiId,
  payeeName,
  paymentAmount,
  orderId,
  onFocusQrCode,
}: UpiAppSelectorProps) {
  const [platform, setPlatform] = useState<ClientDevicePlatform>("desktop");
  const [useChromeIntent, setUseChromeIntent] = useState(false);
  const [detecting, setDetecting] = useState(true);
  const [nativeBridge, setNativeBridge] = useState<NativeUpiBridgeResult>({
    hasBridge: false,
    installedAppIds: [],
  });
  const [confirmedAppIds, setConfirmedAppIds] = useState<Set<SupportedUpiAppId>>(new Set());
  const [unavailableAppIds, setUnavailableAppIds] = useState<Set<SupportedUpiAppId>>(new Set());
  const [androidChooserUnavailable, setAndroidChooserUnavailable] = useState(false);
  const [appOpenedBanner, setAppOpenedBanner] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState<"upi" | "details" | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const launchCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;

    const ua = navigator.userAgent || "";
    const navPlatform = navigator.platform || "";
    const touchPoints = navigator.maxTouchPoints || 0;

    const detectedPlatform = detectClientPlatform(ua, navPlatform, touchPoints);
    const chromeAndroid = isChromiumAndroidBrowser(ua);

    setPlatform(detectedPlatform);
    setUseChromeIntent(chromeAndroid);

    const bridge = readNativeUpiBridge();
    setNativeBridge(bridge);

    const storedConfirmed = readStoredAppSet(UPI_CONFIRMED_APPS_KEY);
    const storedUnavailable = readStoredAppSet(UPI_UNAVAILABLE_APPS_KEY);

    // Check URL parameter set if Android Chrome S.browser_fallback_url returned after missing app
    const urlParams = new URLSearchParams(window.location.search);
    const missingAppParam = urlParams.get("upi_unavailable") as SupportedUpiAppId | null;
    if (missingAppParam && UPI_APP_CATALOG.some((a) => a.id === missingAppParam)) {
      storedUnavailable.add(missingAppParam);
      storedConfirmed.delete(missingAppParam);
      writeStoredAppSet(UPI_UNAVAILABLE_APPS_KEY, storedUnavailable);
      writeStoredAppSet(UPI_CONFIRMED_APPS_KEY, storedConfirmed);

      const appLabel =
        UPI_APP_CATALOG.find((a) => a.id === missingAppParam)?.name || missingAppParam;
      toast.error(`${appLabel} is not installed on this device.`);

      urlParams.delete("upi_unavailable");
      const cleanSearch = urlParams.toString();
      const nextUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", nextUrl);
    }

    setConfirmedAppIds(storedConfirmed);
    setUnavailableAppIds(storedUnavailable);

    if (detectedPlatform === "android" && !bridge.hasBridge) {
      probeBrowserPaymentRequestApps(upiString)
        .then((detected) => {
          if (cancelled || detected.length === 0) return;
          setConfirmedAppIds((prev) => {
            const next = new Set(prev);
            for (const id of detected) {
              if (!storedUnavailable.has(id)) {
                next.add(id);
              }
            }
            return next;
          });
        })
        .finally(() => {
          if (!cancelled) setDetecting(false);
        });
    } else {
      setDetecting(false);
    }

    return () => {
      cancelled = true;
      launchCleanupRef.current?.();
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, [upiString]);

  const resolvedUpiId = useMemo(
    () => extractUpiId(upiString, upiId),
    [upiString, upiId]
  );

  const genericUpiUrl = useMemo(
    () => buildGenericUpiIntentUrl(upiString),
    [upiString]
  );

  const visibleApps = useMemo(() => {
    const fallbackBaseUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}${window.location.pathname}`
        : undefined;

    return resolveVisibleUpiApps({
      platform,
      upiString,
      useChromeIntent,
      fallbackBaseUrl,
      nativeBridge,
      confirmedAppIds,
      unavailableAppIds,
    });
  }, [
    platform,
    upiString,
    useChromeIntent,
    nativeBridge,
    confirmedAppIds,
    unavailableAppIds,
  ]);

  const markAppConfirmed = useCallback((appId: SupportedUpiAppId, appName: string) => {
    setConfirmedAppIds((prev) => {
      const next = new Set(prev);
      next.add(appId);
      writeStoredAppSet(UPI_CONFIRMED_APPS_KEY, next);
      return next;
    });
    setUnavailableAppIds((prev) => {
      if (!prev.has(appId)) return prev;
      const next = new Set(prev);
      next.delete(appId);
      writeStoredAppSet(UPI_UNAVAILABLE_APPS_KEY, next);
      return next;
    });
    setAppOpenedBanner(
      `${appName} opened. Complete your exact ₹${paymentAmount} payment inside ${appName}, then tap "I HAVE PAID" below for verification.`
    );
  }, [paymentAmount]);

  const markAppUnavailable = useCallback((appId: SupportedUpiAppId, appName: string) => {
    setUnavailableAppIds((prev) => {
      const next = new Set(prev);
      next.add(appId);
      writeStoredAppSet(UPI_UNAVAILABLE_APPS_KEY, next);
      return next;
    });
    setConfirmedAppIds((prev) => {
      if (!prev.has(appId)) return prev;
      const next = new Set(prev);
      next.delete(appId);
      writeStoredAppSet(UPI_CONFIRMED_APPS_KEY, next);
      return next;
    });
    toast.error(`${appName} could not be opened on this device.`);
  }, []);

  const launchPaymentUri = useCallback(
    (url: string, target: { appId?: SupportedUpiAppId; appName: string }) => {
      if (!url) return;

      // Clear any pending verification monitor from a previous tap
      launchCleanupRef.current?.();

      let appLeftBrowser = false;

      const onAppSwitch = () => {
        if (document.visibilityState === "hidden") {
          appLeftBrowser = true;
          cleanup();
          if (target.appId) {
            markAppConfirmed(target.appId, target.appName);
          } else {
            setAppOpenedBanner(
              `UPI app chooser opened. Complete the exact ₹${paymentAmount} payment, then tap "I HAVE PAID" below.`
            );
          }
        }
      };

      const onPageHideOrBlur = () => {
        appLeftBrowser = true;
        cleanup();
        if (target.appId) {
          markAppConfirmed(target.appId, target.appName);
        } else {
          setAppOpenedBanner(
            `UPI app opened. Complete the exact ₹${paymentAmount} payment, then tap "I HAVE PAID" below.`
          );
        }
      };

      const timer = window.setTimeout(() => {
        cleanup();
        if (!appLeftBrowser && document.visibilityState !== "hidden") {
          if (target.appId) {
            markAppUnavailable(target.appId, target.appName);
          } else {
            setAndroidChooserUnavailable(true);
            toast.error("No compatible UPI app opened on this device. Please scan the QR code or copy the UPI ID.");
          }
        }
      }, 1850);

      const cleanup = () => {
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", onAppSwitch);
        window.removeEventListener("pagehide", onPageHideOrBlur);
        window.removeEventListener("blur", onPageHideOrBlur);
        launchCleanupRef.current = null;
      };

      launchCleanupRef.current = cleanup;
      document.addEventListener("visibilitychange", onAppSwitch);
      window.addEventListener("pagehide", onPageHideOrBlur);
      window.addEventListener("blur", onPageHideOrBlur);

      window.location.href = url;
    },
    [markAppConfirmed, markAppUnavailable, paymentAmount]
  );

  const handleCopy = async (kind: "upi" | "details") => {
    const text =
      kind === "upi"
        ? resolvedUpiId
        : formatCopyPaymentDetails({
            upiId: resolvedUpiId,
            payeeName,
            amount: paymentAmount,
            orderId,
          });

    const ok = await copyTextWithFeedback(text);
    if (!ok) {
      toast.error("Copy failed. Please copy manually.");
      return;
    }

    setCopiedState(kind);
    toast.success(kind === "upi" ? "UPI ID copied!" : "Payment details copied!");
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedState(null), 2200);
  };

  // Determine whether any app option or OS UPI chooser is available on this device
  const canShowAndroidSystemChooser =
    platform === "android" && !nativeBridge.hasBridge && !androidChooserUnavailable && Boolean(genericUpiUrl);
  const hasAnyPayAppOption = visibleApps.length > 0 || canShowAndroidSystemChooser;

  return (
    <div className="mb-4 space-y-3 text-left">
      <div className="rounded-xl bg-[#0e0e17] border border-gray-800 p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h4 className="text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white flex items-center gap-2">
            <Smartphone size={16} className="text-neon-cyan shrink-0" />
            <span>Pay Using UPI App</span>
          </h4>
          {platform === "android" && !detecting && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-cyan-500/15 text-neon-cyan border border-cyan-500/30">
              {nativeBridge.hasBridge ? "Device Detected" : "Android OS Filtered"}
            </span>
          )}
          {platform === "ios" && !detecting && (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/30">
              iOS App Links
            </span>
          )}
        </div>

        {/* Platform-specific honest helper notice */}
        {platform === "ios" && hasAnyPayAppOption && !nativeBridge.hasBridge && (
          <p className="text-[11px] text-gray-400 flex items-start gap-1.5 leading-relaxed">
            <Info size={13} className="text-purple-400 shrink-0 mt-0.5" />
            <span>
              Safari and Chrome on iOS cannot scan installed apps beforehand. Tap your UPI app below to try opening it, or scan the QR code above.
            </span>
          </p>
        )}

        {platform === "android" && !nativeBridge.hasBridge && hasAnyPayAppOption && (
          <p className="text-[11px] text-gray-400 flex items-start gap-1.5 leading-relaxed">
            <Info size={13} className="text-cyan-400 shrink-0 mt-0.5" />
            <span>
              {visibleApps.length > 0
                ? "Verified available UPI apps are shown below, or use the Android system picker to choose any installed UPI app on your phone."
                : "Tap below to open Android's system UPI picker, which shows only the UPI apps installed on your device."}
            </span>
          </p>
        )}

        {/* Confirmation Reminder Banner after opening app (never marks paid) */}
        {appOpenedBanner && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 p-2.5 text-xs text-emerald-200 leading-relaxed">
            {appOpenedBanner}
          </div>
        )}

        {/* Confirmed / Try-Open App Grid */}
        {visibleApps.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {visibleApps.map((option) => (
              <button
                key={option.app.id}
                type="button"
                onClick={() =>
                  launchPaymentUri(option.launchUrl, {
                    appId: option.app.id,
                    appName: option.app.name,
                  })
                }
                className="flex items-center justify-between gap-2.5 p-2.5 sm:p-3 min-h-[52px] rounded-xl bg-[#151522] hover:bg-[#1b1b2d] border border-gray-700/80 hover:border-neon-purple/70 transition-all text-left group active:scale-[0.99]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <UpiAppLogo appId={option.app.id} className="w-8 h-8 shrink-0 rounded-lg" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{option.app.name}</p>
                    <p
                      className={`text-[10px] font-semibold truncate ${
                        option.status === "confirmed" ? "text-emerald-400" : "text-purple-300"
                      }`}
                    >
                      {option.actionLabel}
                    </p>
                  </div>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                    option.status === "confirmed"
                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                      : "bg-purple-500/15 text-purple-200 border-purple-500/30"
                  }`}
                >
                  {option.badgeLabel}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Android OS System Picker (displays strictly installed UPI apps on Android OS) */}
        {canShowAndroidSystemChooser && (
          <button
            type="button"
            onClick={() =>
              launchPaymentUri(genericUpiUrl, { appName: "Installed UPI App" })
            }
            className="w-full bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-extrabold py-3 min-h-[48px] px-4 rounded-xl flex items-center justify-center gap-2.5 shadow-lg shadow-cyan-500/20 text-sm tracking-wide transition-all active:scale-[0.99]"
          >
            <UpiAppLogo appId="upi" className="w-6 h-6 shrink-0 rounded-md" />
            <span>
              {visibleApps.length > 0
                ? "CHOOSE OTHER INSTALLED UPI APP"
                : "PAY VIA INSTALLED UPI APP"}
            </span>
            <ExternalLink size={16} className="shrink-0" />
          </button>
        )}

        {/* Fallback Block when no compatible app is detected (Desktop, empty native bridge, or failed app launch) */}
        {!hasAnyPayAppOption && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/40 p-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <ShieldAlert size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-100/90 leading-relaxed">
                <p className="font-bold text-amber-300">
                  No compatible UPI app detected on this device
                </p>
                <p className="mt-0.5 text-gray-300">
                  Use the Dynamic UPI QR Code above or copy the UPI ID and payment details below to pay manually from any UPI app.
                </p>
              </div>
            </div>

            {onFocusQrCode && (
              <button
                type="button"
                onClick={onFocusQrCode}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 min-h-[44px] rounded-lg bg-neon-purple/20 hover:bg-neon-purple/30 text-neon-purple border border-neon-purple/40 text-xs font-bold transition-colors"
              >
                <QrCode size={15} />
                <span>View Dynamic UPI QR Code Above</span>
              </button>
            )}
          </div>
        )}

        {/* Always-available manual fallback controls: Copy UPI ID & Copy Payment Details */}
        {resolvedUpiId && (
          <div className="pt-2 border-t border-gray-800/90 space-y-2">
            <div className="flex items-center justify-between gap-2 bg-[#0a0a10] border border-gray-800 rounded-lg px-3 py-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-gray-500 font-bold">
                  UPI ID
                </p>
                <p className="text-xs sm:text-sm font-mono font-bold text-neon-cyan truncate select-all">
                  {resolvedUpiId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy("upi")}
                aria-label={`Copy UPI ID ${resolvedUpiId}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-gray-800 hover:bg-gray-700 text-white text-xs font-bold border border-gray-700 transition-colors shrink-0"
              >
                {copiedState === "upi" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                <span>{copiedState === "upi" ? "Copied" : "Copy UPI ID"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleCopy("details")}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 min-h-[42px] rounded-lg bg-gray-900 hover:bg-gray-800 text-gray-200 text-xs font-semibold border border-gray-800 transition-colors"
            >
              {copiedState === "details" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
              <span>
                {copiedState === "details"
                  ? "Payment Details Copied"
                  : `Copy Payment Details (UPI ID + ₹${paymentAmount} + Ref)`}
              </span>
            </button>

            <span className="sr-only" role="status">
              {copiedState === "upi"
                ? "UPI ID copied"
                : copiedState === "details"
                ? "Payment details copied"
                : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
