"use client";

import type { SupportedUpiAppId } from "@/lib/payments/upiApps";

interface LogoProps {
  appId: SupportedUpiAppId | "upi";
  className?: string;
}

export function UpiAppLogo({ appId, className = "w-8 h-8" }: LogoProps) {
  switch (appId) {
    case "gpay":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#ffffff" />
          <path
            d="M28.6 20.2c0-.7-.1-1.3-.2-2H20v3.8h4.8c-.2 1.1-.8 2-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.7z"
            fill="#4285F4"
          />
          <path
            d="M20 29c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.9.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8h-3v2.3C13.4 27 16.5 29 20 29z"
            fill="#34A853"
          />
          <path
            d="M14.9 21.7c-.2-.5-.3-1.1-.3-1.7s.1-1.2.3-1.7v-2.3h-3C11.3 17.2 11 18.6 11 20s.3 2.8.9 4l3-2.3z"
            fill="#FBBC05"
          />
          <path
            d="M20 14.5c1.3 0 2.5.5 3.4 1.3l2.6-2.6C24.5 11.8 22.4 11 20 11c-3.5 0-6.6 2-8.1 5l3 2.3c.7-2.2 2.7-3.8 5.1-3.8z"
            fill="#EA4335"
          />
        </svg>
      );

    case "phonepe":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#5F259F" />
          <path
            d="M13 13.5h14v2.8h-3.4v10.2h-2.8V16.3h-3.1c.2.7.3 1.4.3 2.2 0 2.7-1.9 4.5-4.7 4.5-.8 0-1.6-.2-2.2-.5v3.9h-2.6V13.5H13zm3.6 6.8c1.1 0 1.8-.7 1.8-1.8 0-1.1-.7-1.9-1.8-1.9h-1.4v3.4c.4.2.9.3 1.4.3z"
            fill="#ffffff"
          />
        </svg>
      );

    case "paytm":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#ffffff" />
          <path
            d="M7 17.5h3.2c1.6 0 2.6.9 2.6 2.3s-1 2.3-2.6 2.3H9v2.4H7v-7zm2 3h1c.6 0 .9-.3.9-.7s-.3-.7-.9-.7H9v1.4z"
            fill="#002970"
          />
          <path
            d="M13.5 22.8c0-1.1.8-1.8 2.2-1.9l1.3-.1v-.2c0-.5-.3-.8-.9-.8-.6 0-.9.2-1 .6h-1.8c.2-1.3 1.3-2 2.9-2 1.7 0 2.8.8 2.8 2.3v3.8h-1.9v-.7c-.5.6-1.1.9-1.9.9-1.1 0-1.7-.8-1.7-1.9zm3.5-.5v-.4l-1 .1c-.5 0-.8.2-.8.6 0 .4.3.6.7.6.6 0 1.1-.4 1.1-.9z"
            fill="#002970"
          />
          <path
            d="M21 24.5v-1.7h1.4v-2.4H21v-1.7h1.4v-1.2h2v1.2h1.3v1.7h-1.3v2.4h1.3v1.7H21zM26.5 18.7h1.9v.7c.4-.5 1-.8 1.7-.8.8 0 1.4.3 1.7.9.5-.6 1.1-.9 1.9-.9 1.2 0 2 .8 2 2.2v3.7h-2v-3.2c0-.6-.3-1-.8-1-.5 0-.9.4-.9 1v3.2h-2v-3.2c0-.6-.3-1-.8-1-.5 0-.9.4-.9 1v3.2h-2v-5.8z"
            fill="#00BAF2"
          />
        </svg>
      );

    case "bhim":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#ffffff" />
          <polygon points="15,9 24,20 15,31 19,20" fill="#F37021" />
          <polygon points="21,9 30,20 21,31 25,20" fill="#008C45" />
        </svg>
      );

    case "cred":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#121218" stroke="#374151" strokeWidth="1.5" />
          <path
            d="M12 11h16v10.5c0 4.6-3.3 8.1-8 9.5-4.7-1.4-8-4.9-8-9.5V11z"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.2"
          />
          <path
            d="M16 15.5h8v4.8c0 2.3-1.6 4.1-4 4.9-2.4-.8-4-2.6-4-4.9v-4.8z"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.6"
          />
        </svg>
      );

    case "amazonpay":
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#232F3E" />
          <text
            x="20"
            y="22"
            textAnchor="middle"
            fill="#ffffff"
            fontSize="13"
            fontWeight="800"
            fontFamily="system-ui, sans-serif"
          >
            Pay
          </text>
          <path
            d="M11 26.5c5.5 3.3 12.5 3.3 18 0"
            fill="none"
            stroke="#FF9900"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <polygon points="27,25 30,26 28,28.8" fill="#FF9900" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#0F172A" stroke="#06B6D4" strokeWidth="1.5" />
          <polygon points="14,10 23,20 14,30 18,20" fill="#F97316" />
          <polygon points="20,10 29,20 20,30 24,20" fill="#22C55E" />
        </svg>
      );
  }
}
