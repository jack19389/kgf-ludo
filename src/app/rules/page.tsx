"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUp,
  Bell,
  Camera,
  Crown,
  Flame,
  Gamepad2,
  KeyRound,
  MessageSquare,
  Scale,
  ScrollText,
  Search,
  Shield,
  ShieldAlert,
  Swords,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useGameMode } from "@/providers/GameModeProvider";

interface RuleSection {
  id: string;
  number: number;
  emoji: string;
  title: string;
  shortLabel: string;
  icon: any;
  accent?: "default" | "classic" | "one-kill" | "danger" | "gold";
  rules?: string[];
  intro?: string;
  bullets?: string[];
  footerNote?: string;
  paragraphs?: string[];
  hasSupportCta?: boolean;
}

const RULE_SECTIONS: RuleSection[] = [
  {
    id: "section-1",
    number: 1,
    emoji: "📜",
    title: "1. सामान्य नियम (GENERAL RULES)",
    shortLabel: "1. सामान्य नियम",
    icon: ScrollText,
    rules: [
      "🤝 सभी खिलाड़ियों को ईमानदारी और सम्मान के साथ खेलना होगा।",
      "📝 मैच बनाते और जॉइन करते समय सही जानकारी देना अनिवार्य है।",
      "🎮 मैच जॉइन करने से पहले गेम मोड और एंट्री अमाउंट जाँच लें।",
      "🚫 नकली जानकारी, फर्जी स्क्रीनशॉट या रिजल्ट में हेरफेर करना मना है।",
      "💬 दूसरे खिलाड़ियों या एडमिन के साथ अभद्र व्यवहार न करें।",
      "🔍 नियमों के उल्लंघन की शिकायत मिलने पर एडमिन जाँच कर सकता है।",
    ],
  },
  {
    id: "section-2",
    number: 2,
    emoji: "🎲",
    title: "2. LUDO CLASSIC के नियम",
    shortLabel: "2. Ludo Classic",
    icon: Gamepad2,
    accent: "classic",
    rules: [
      "🎯 Ludo Classic मैच केवल ऑफिशियल Ludo Classic मोड में खेलें।",
      "🔑 केवल Ludo Classic का रूम कोड ही जमा करें।",
      "🚫 1 Kill / 1 Goti का रूम कोड Ludo Classic में डालना मना है।",
      "💰 मैच जॉइन करने से पहले एंट्री अमाउंट की जाँच करें।",
      "✅ मैच की सभी शर्तें समझकर ही मैच में शामिल हों।",
    ],
  },
  {
    id: "section-3",
    number: 3,
    emoji: "⚔️",
    title: "3. 1 KILL / 1 GOTI के नियम",
    shortLabel: "3. 1 Kill / 1 Goti",
    icon: Swords,
    accent: "one-kill",
    rules: [
      "🎯 1 Kill मैच केवल ऑफिशियल 1 Kill / 1 Goti मोड में खेलें।",
      "🔑 केवल 1 Kill / 1 Goti का रूम कोड ही जमा करें।",
      "🚫 Ludo Classic का रूम कोड 1 Kill मैच में डालना मना है।",
      "⚠️ रूम कोड जमा करने से पहले गेम मोड की चेतावनी पढ़ना और पुष्टि करना अनिवार्य है।",
      "🚨 गलत गेम मोड का रूम कोड जमा करने पर विरोधी खिलाड़ी रिपोर्ट कर सकता है।",
      "⚖️ एडमिन द्वारा उल्लंघन की पुष्टि होने पर लागू नियमों के अनुसार जुर्माना लगाया जा सकता है।",
    ],
  },
  {
    id: "section-4",
    number: 4,
    emoji: "🔍",
    title: "4. MATCH CREATE और JOIN के नियम",
    shortLabel: "4. Match Create & Join",
    icon: Search,
    rules: [
      "➕ खिलाड़ी वेबसाइट पर उपलब्ध विकल्पों से मैच बना सकते हैं।",
      "👀 मैच जॉइन करने से पहले गेम मोड, एंट्री अमाउंट और मैच की जानकारी देखें।",
      "🔒 सक्रिय मैच और मैचमेकिंग के नियमों का पालन करें।",
      "🤝 मैच कन्फर्म होने के बाद उसमें बदलाव केवल अधिकृत प्रक्रिया से हो सकता है।",
      "❌ रद्द या बिना कन्फर्म हुए मैच को पूरा मैच नहीं माना जाएगा।",
      "📜 केवल कन्फर्म हुए मैच ही स्थायी मैच रिकॉर्ड में शामिल होंगे।",
    ],
  },
  {
    id: "section-5",
    number: 5,
    emoji: "🔑",
    title: "5. ROOM CODE के नियम",
    shortLabel: "5. Room Code",
    icon: KeyRound,
    rules: [
      "📱 रूम कोड ऑफिशियल Ludo गेम के अंदर स्वयं बनाएँ।",
      "🚫 नकली या अनधिकृत रूम कोड का उपयोग न करें।",
      "👁️ रूम कोड जमा करने से पहले उसे ध्यान से जाँचें।",
      "🔐 अपना रूम कोड अनजान लोगों के साथ साझा न करें।",
      "📢 गलत रूम कोड की स्थिति में रिपोर्ट या सपोर्ट सिस्टम का उपयोग करें।",
    ],
  },
  {
    id: "section-6",
    number: 6,
    emoji: "📸",
    title: "6. SCREENSHOT और RESULT VERIFICATION",
    shortLabel: "6. Screenshot & Result",
    icon: Camera,
    rules: [
      "📷 मैच का रिजल्ट साबित करने के लिए असली स्क्रीनशॉट जमा करें।",
      "🔍 स्क्रीनशॉट में मैच का रिजल्ट स्पष्ट दिखाई देना चाहिए।",
      "🚫 एडिट किया हुआ या दूसरे मैच का स्क्रीनशॉट इस्तेमाल करना मना है।",
      "⏳ स्क्रीनशॉट वेबसाइट पर दिए गए निर्धारित समय के अंदर जमा करें।",
      "👤 यदि निर्धारित समय में केवल एक खिलाड़ी वैध स्क्रीनशॉट जमा करता है, तो लागू वेरिफिकेशन नियमों के अनुसार रिजल्ट तय किया जा सकता है।",
      "⚖️ दोनों खिलाड़ियों के स्क्रीनशॉट आने या विवाद होने पर मैच एडमिन रिव्यू में जा सकता है।",
      "📂 एडमिन अतिरिक्त सबूत माँग सकता है।",
      "🏆 अंतिम सेटलमेंट वेरिफाइड रिजल्ट के अनुसार होगा।",
    ],
  },
  {
    id: "section-7",
    number: 7,
    emoji: "🚨",
    title: "7. REPORT और DISPUTE के नियम",
    shortLabel: "7. Report & Dispute",
    icon: ShieldAlert,
    accent: "danger",
    rules: [
      "📢 गलत गेम मोड, फर्जी स्क्रीनशॉट या अन्य उल्लंघन की रिपोर्ट करें।",
      "📸 रिपोर्ट के साथ सही जानकारी और सबूत देना आवश्यक है।",
      "⚠️ केवल रिपोर्ट करने से किसी खिलाड़ी का दोषी होना साबित नहीं होता।",
      "🛡️ एडमिन सबूतों की जाँच करके निर्णय लेगा।",
      "🚫 झूठी या जानबूझकर गलत रिपोर्ट करने पर कार्रवाई हो सकती है।",
      "⏸️ विवादित मैच का सेटलमेंट जाँच पूरी होने तक रोका जा सकता है।",
    ],
  },
  {
    id: "section-8",
    number: 8,
    emoji: "💰",
    title: "8. WALLET और COINS के नियम",
    shortLabel: "8. Wallet & Coins",
    icon: Wallet,
    accent: "gold",
    rules: [
      "🪙 मैच जॉइन करने से पहले अपना वॉलेट बैलेंस चेक करें।",
      "💵 मैच की एंट्री अमाउंट और लागू प्लेटफॉर्म फीस पहले दिखाई जाएगी।",
      "📜 सभी वॉलेट ट्रांजैक्शन हिस्ट्री में दर्ज होंगे।",
      "🚫 वॉलेट बैलेंस या ट्रांजैक्शन में हेरफेर करना मना है।",
      "⚖️ लागू नियमों के अनुसार सत्यापित जुर्माने से वॉलेट बैलेंस नेगेटिव हो सकता है।",
      "🔄 नेगेटिव बैलेंस होने पर आने वाले नए कॉइन पहले बकाया राशि में समायोजित किए जा सकते हैं।",
      "⛔ पर्याप्त उपलब्ध बैलेंस न होने पर पेड मैच जॉइन नहीं किया जा सकेगा।",
      "🏦 डिपॉजिट, विड्रॉल, रिफंड और सेटलमेंट भुगतान एवं वेरिफिकेशन नीति के अनुसार होंगे।",
    ],
  },
  {
    id: "section-9",
    number: 9,
    emoji: "👑",
    title: "9. ADMIN REVIEW और ACTION",
    shortLabel: "9. Admin Review",
    icon: Scale,
    accent: "gold",
    intro: "नियमों का उल्लंघन साबित होने पर एडमिन उचित कार्रवाई कर सकता है:",
    bullets: [
      "❌ गलत स्क्रीनशॉट अस्वीकार करना।",
      "⚖️ मैच को DISPUTED घोषित करना।",
      "🚫 गलत मैच लिस्टिंग रद्द करना।",
      "💰 लागू नियमों के अनुसार सत्यापित जुर्माना लगाना।",
      "🔒 गंभीर या बार-बार उल्लंघन पर अकाउंट प्रतिबंधित करना।",
      "📜 गलत ट्रांजैक्शन को अधिकृत प्रक्रिया से ठीक करना।",
    ],
    footerNote: "🔐 सभी जुर्माने और मैच रिजल्ट में बदलाव का रिकॉर्ड सुरक्षित रखा जाएगा।",
  },
  {
    id: "section-10",
    number: 10,
    emoji: "🛡️",
    title: "10. ACCOUNT और WEBSITE SECURITY",
    shortLabel: "10. Security",
    icon: Shield,
    rules: [
      "🔑 अपने लॉगिन विवरण सुरक्षित रखें।",
      "🚫 किसी दूसरे खिलाड़ी का अकाउंट खोलने की कोशिश न करें।",
      "🔒 बिना अनुमति ADMIN PANEL खोलने की कोशिश न करें।",
      "⚠️ वेबसाइट के बग या सिक्योरिटी सिस्टम का गलत फायदा न उठाएँ।",
      "📩 सुरक्षा संबंधी समस्या मिलने पर एडमिन को सूचित करें।",
    ],
  },
  {
    id: "section-11",
    number: 11,
    emoji: "🔔",
    title: "11. RULES में बदलाव",
    shortLabel: "11. Rules बदलाव",
    icon: Bell,
    paragraphs: [
      "KGF Ludo आवश्यकता के अनुसार नियमों में बदलाव कर सकता है।",
      "📢 महत्वपूर्ण बदलावों की जानकारी वेबसाइट पर दी जानी चाहिए।",
    ],
  },
  {
    id: "section-12",
    number: 12,
    emoji: "💬",
    title: "12. HELP & SUPPORT",
    shortLabel: "12. Help & Support",
    icon: MessageSquare,
    paragraphs: [
      "मैच विवाद, वॉलेट समस्या या किसी अन्य सहायता के लिए वेबसाइट के उपलब्ध ADMIN CHAT / SUPPORT फीचर का उपयोग करें।",
    ],
    hasSupportCta: true,
  },
];

export default function RulesPage() {
  const { user, loading } = useAuth();
  const { isOneKillMode } = useGameMode();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.push("/");
    }
  }, [user, loading, router]);

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/dashboard");
    }
  };

  const scrollToSection = (id: string) => {
    if (typeof document === "undefined") return;
    const el = document.getElementById(id);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const scrollToTop = () => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  if (loading || !user) {
    return (
      <div className="flex items-center justify-center h-[70vh]">
        <div
          className={`w-12 h-12 border-4 border-t-transparent rounded-full animate-spin ${
            isOneKillMode ? "border-[#B76CFF]" : "border-neon-purple"
          }`}
        />
      </div>
    );
  }

  return (
    <div id="rules-top" className="max-w-5xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-500">
      {/* Top Action Bar with Back Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleBack}
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border text-xs sm:text-sm font-bold transition-all active:scale-95 ${
            isOneKillMode
              ? "bg-[#140E1D] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF]"
              : "bg-[#14141e] border-gray-800 text-gray-200 hover:border-neon-cyan hover:text-neon-cyan"
          }`}
        >
          <ArrowLeft size={16} /> Back
        </button>

        <Link
          href="/dashboard"
          className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border text-xs sm:text-sm font-bold transition-all ${
            isOneKillMode
              ? "bg-[#191124] border-[#49305F] text-white hover:border-[#B76CFF]"
              : "bg-white/5 border-white/10 text-gray-200 hover:border-neon-purple"
          }`}
        >
          <Gamepad2 size={16} /> Dashboard
        </Link>
      </div>

      {/* KGF LUDO Hero Header */}
      <section
        className={`glass-card rounded-2xl p-5 sm:p-8 border relative overflow-hidden ${
          isOneKillMode
            ? "bg-[#140E1D] border-[#49305F] shadow-[0_0_28px_rgba(183,108,255,0.2)]"
            : "bg-gradient-to-br from-[#14141e] via-[#171324] to-[#0f172a] border-neon-purple/40 shadow-[0_0_24px_rgba(157,78,221,0.18)]"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center shrink-0 border ${
                isOneKillMode
                  ? "bg-[#191124] border-[#B76CFF]/60 text-[#E0B3FF]"
                  : "bg-gradient-to-br from-neon-purple/25 to-neon-pink/25 border-neon-purple/50 text-yellow-400"
              }`}
            >
              <Crown size={28} />
            </div>
            <div>
              <h1
                className={`text-xl sm:text-3xl font-black tracking-tight ${
                  isOneKillMode
                    ? "text-transparent bg-clip-text bg-gradient-to-r from-[#B76CFF] via-[#E0B3FF] to-[#D946EF]"
                    : "neon-text-purple"
                }`}
              >
                🎮 👑 KGF LUDO
              </h1>
              <h2 className="text-sm sm:text-lg font-extrabold text-white mt-0.5">
                🏆 गेम के नियम एवं खिलाड़ी दिशानिर्देश
              </h2>
            </div>
          </div>

          <span
            className={`self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-extrabold border ${
              isOneKillMode
                ? "bg-[#191124] border-[#B76CFF]/50 text-[#E0B3FF]"
                : "bg-neon-cyan/10 border-neon-cyan/30 text-neon-cyan"
            }`}
          >
            {isOneKillMode ? <Flame size={14} /> : <ScrollText size={14} />}
            Official Player Rulebook
          </span>
        </div>

        <div className="mt-5 space-y-3 text-sm sm:text-base text-gray-200 leading-[1.75]">
          <p className="font-extrabold text-white text-base sm:text-lg">
            🎲 WELCOME TO KGF LUDO!
          </p>
          <p className="font-semibold text-white">
            आपका स्वागत है KGF Ludo में! ❤️
          </p>
          <p className="text-gray-300">
            हमारा उद्देश्य सभी खिलाड़ियों को एक निष्पक्ष, सुरक्षित और मनोरंजक गेमिंग अनुभव देना है।
          </p>
          <div
            className={`rounded-xl border p-3.5 sm:p-4 text-xs sm:text-sm leading-relaxed ${
              isOneKillMode
                ? "bg-[#191124] border-[#B76CFF]/45 text-[#E6DFF0]"
                : "bg-amber-500/10 border-amber-500/35 text-amber-100"
            }`}
          >
            ⚠️ वेबसाइट का उपयोग करने और मैच खेलने से पहले सभी नियम ध्यान से पढ़ें। मैच में भाग लेने का अर्थ है कि आप लागू नियमों का पालन करने के लिए सहमत हैं।
          </div>
        </div>
      </section>

      {/* Quick Smooth Scroll Section Navigation */}
      <nav aria-label="Rule Sections Quick Navigation" className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
          सभी 12 अनुभाग (Quick Jump)
        </p>
        <div className="flex flex-wrap gap-2">
          {RULE_SECTIONS.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => scrollToSection(sec.id)}
              className={`px-3 py-1.5 min-h-[36px] rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                isOneKillMode
                  ? "bg-[#140E1D] border-[#49305F] text-[#E0B3FF] hover:border-[#B76CFF] hover:text-white"
                  : "bg-[#14141e] border-gray-800 text-gray-300 hover:border-neon-cyan hover:text-neon-cyan"
              }`}
            >
              {sec.emoji} {sec.shortLabel}
            </button>
          ))}
        </div>
      </nav>

      {/* All 12 Rule Section Cards */}
      <div className="space-y-5">
        {RULE_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const borderTone =
            sec.accent === "one-kill"
              ? "border-[#B76CFF]/60 bg-[#140E1D] shadow-[0_0_20px_rgba(183,108,255,0.12)]"
              : sec.accent === "classic"
                ? "border-neon-cyan/40 bg-[#111622]"
                : sec.accent === "danger"
                  ? "border-rose-500/40 bg-[#1a1116]"
                  : sec.accent === "gold"
                    ? "border-amber-500/40 bg-[#171412]"
                    : isOneKillMode
                      ? "border-[#49305F] bg-[#140E1D]"
                      : "border-gray-800 bg-[#14141e]";

          const iconTone =
            sec.accent === "one-kill"
              ? "bg-[#191124] border-[#B76CFF]/50 text-[#E0B3FF]"
              : sec.accent === "classic"
                ? "bg-neon-cyan/10 border-neon-cyan/40 text-neon-cyan"
                : sec.accent === "danger"
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-400"
                  : sec.accent === "gold"
                    ? "bg-amber-500/10 border-amber-500/40 text-amber-400"
                    : isOneKillMode
                      ? "bg-[#191124] border-[#49305F] text-[#B76CFF]"
                      : "bg-neon-purple/10 border-neon-purple/30 text-neon-purple";

          return (
            <section
              key={sec.id}
              id={sec.id}
              className={`scroll-mt-24 rounded-2xl border p-4 sm:p-6 space-y-4 transition-colors ${borderTone}`}
            >
              <div className="flex items-center gap-3 pb-3 border-b border-white/10">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconTone}`}
                >
                  <Icon size={20} />
                </div>
                <h3 className="text-base sm:text-xl font-extrabold text-white tracking-tight">
                  {sec.emoji} {sec.title}
                </h3>
              </div>

              {sec.rules && (
                <ol className="space-y-2.5 text-sm sm:text-[15px] text-gray-200 leading-[1.75]">
                  {sec.rules.map((rule, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 bg-black/25 border border-white/5 rounded-xl px-3.5 py-2.5"
                    >
                      <span
                        className={`font-mono font-extrabold text-xs sm:text-sm mt-0.5 shrink-0 w-5 text-center ${
                          isOneKillMode ? "text-[#E0B3FF]" : "text-neon-cyan"
                        }`}
                      >
                        {idx + 1}.
                      </span>
                      <span className="flex-1">{rule}</span>
                    </li>
                  ))}
                </ol>
              )}

              {sec.intro && (
                <p className="text-sm sm:text-[15px] font-semibold text-white leading-[1.75]">
                  {sec.intro}
                </p>
              )}

              {sec.bullets && (
                <ul className="space-y-2 text-sm sm:text-[15px] text-gray-200 leading-[1.75]">
                  {sec.bullets.map((bullet, idx) => (
                    <li
                      key={idx}
                      className="bg-black/25 border border-white/5 rounded-xl px-3.5 py-2.5"
                    >
                      {bullet}
                    </li>
                  ))}
                </ul>
              )}

              {sec.footerNote && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-amber-200 leading-relaxed">
                  {sec.footerNote}
                </div>
              )}

              {sec.paragraphs && (
                <div className="space-y-2.5 text-sm sm:text-[15px] text-gray-200 leading-[1.75]">
                  {sec.paragraphs.map((p, idx) => (
                    <p
                      key={idx}
                      className="bg-black/25 border border-white/5 rounded-xl px-3.5 py-2.5"
                    >
                      {p ===
                      "मैच विवाद, वॉलेट समस्या या किसी अन्य सहायता के लिए वेबसाइट के उपलब्ध ADMIN CHAT / SUPPORT फीचर का उपयोग करें।" ? (
                        <>
                          मैच विवाद, वॉलेट समस्या या किसी अन्य सहायता के लिए वेबसाइट के उपलब्ध{" "}
                          <strong className="text-white font-bold">ADMIN CHAT / SUPPORT</strong>{" "}
                          फीचर का उपयोग करें।
                        </>
                      ) : (
                        p
                      )}
                    </p>
                  ))}
                </div>
              )}

              {sec.hasSupportCta && (
                <div className="pt-1">
                  <Link
                    href="/support"
                    className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl font-bold text-xs sm:text-sm text-white transition-all ${
                      isOneKillMode
                        ? "bg-gradient-to-r from-[#7E22CE] to-[#C026D3] hover:brightness-110 shadow-[0_0_16px_rgba(183,108,255,0.28)]"
                        : "bg-gradient-to-r from-neon-purple to-neon-pink hover:opacity-90 shadow-[0_0_14px_rgba(236,72,153,0.3)]"
                    }`}
                  >
                    <MessageSquare size={16} /> Open Support &amp; Admin Chat
                  </Link>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Closing KGF LUDO Card */}
      <section
        className={`rounded-2xl border p-6 sm:p-8 text-center space-y-3 ${
          isOneKillMode
            ? "bg-[#140E1D] border-[#B76CFF]/50 shadow-[0_0_24px_rgba(183,108,255,0.18)]"
            : "bg-gradient-to-r from-neon-purple/15 via-[#14141e] to-neon-cyan/15 border-neon-purple/40"
        }`}
      >
        <h3 className="text-xl sm:text-2xl font-black text-white">🏆 👑 KGF LUDO</h3>
        <p
          className={`text-sm sm:text-base font-extrabold tracking-wide ${
            isOneKillMode ? "text-[#E0B3FF]" : "text-neon-cyan"
          }`}
        >
          🎮 PLAY FAIR • PLAY SMART • WIN FAIR
        </p>
        <div className="space-y-1 text-sm sm:text-base text-gray-200 font-semibold pt-1">
          <p>❤️ ईमानदारी से खेलें।</p>
          <p>📸 सही सबूत जमा करें।</p>
          <p>🏆 खेल का आनंद लें!</p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
          <button
            type="button"
            onClick={scrollToTop}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs sm:text-sm font-bold text-gray-200 transition-colors"
          >
            <ArrowUp size={15} /> Back to Top
          </button>
          <button
            type="button"
            onClick={handleBack}
            className={`inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-bold text-white transition-all ${
              isOneKillMode
                ? "bg-[#B76CFF] hover:brightness-110"
                : "bg-neon-purple hover:bg-neon-pink"
            }`}
          >
            <ArrowLeft size={15} /> Return to Previous Page
          </button>
        </div>
      </section>
    </div>
  );
}
