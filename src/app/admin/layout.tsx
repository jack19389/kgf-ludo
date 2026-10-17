"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  LayoutDashboard, Users, CreditCard, Swords, AlertOctagon, Settings, LogOut,
  LineChart, ScrollText, ShieldAlert, UserCog, Activity, LifeBuoy, FileClock,
  Gift, DownloadCloud, FileSignature, HardDrive, AlertTriangle, Flame, ArrowDownToLine
} from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase/config";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!loading && pathname !== '/admin/login') {
      if (!profile || profile.role !== 'ADMIN') {
        router.push("/admin/login");
      }
    }
  }, [profile, loading, router, pathname]);

  if (pathname === '/admin/login') {
    return <main className="min-h-screen bg-[#0a0a0f] font-sans">{children}</main>;
  }

  if (loading || !profile || profile.role !== 'ADMIN') {
    return <div className="min-h-screen flex items-center justify-center bg-[#0a0a0f] text-white">Verifying Access...</div>;
  }

  const modules = [
    {
      title: "Analytics & Ledger",
      items: [
        { name: "Dashboard", href: "/admin", icon: LayoutDashboard },
        { name: "Transaction Ledger", href: "/admin/ledger", icon: ScrollText },
        { name: "Platform Analytics", href: "/admin/analytics", icon: LineChart },
        { name: "Export Reports", href: "/admin/reports", icon: DownloadCloud },
      ]
    },
    {
      title: "Users & Risk",
      items: [
        { name: "User Management", href: "/admin/users", icon: Users },
        { name: "Fraud Monitoring", href: "/admin/fraud", icon: ShieldAlert },
        { name: "Admin Roles", href: "/admin/roles", icon: UserCog },
      ]
    },
    {
      title: "Payments & Matches",
      items: [
        { name: "Payments & Refunds", href: "/admin/payments", icon: CreditCard },
        { name: "Withdrawal Requests", href: "/admin/withdrawals", icon: ArrowDownToLine },
        { name: "Match Settlement", href: "/admin/matches", icon: Swords },
        { name: "Public Games", href: "/admin/public-games", icon: Flame },
        { name: "Disputes & Evidence", href: "/admin/disputes", icon: AlertOctagon },
      ]
    },
    {
      title: "Growth & Content",
      items: [
        { name: "Promotions & Bonus", href: "/admin/promotions", icon: Gift },
        { name: "CMS & Legal Pages", href: "/admin/cms", icon: FileSignature },
      ]
    },
    {
      title: "System & Operations",
      items: [
        { name: "API Management", href: "/admin/api-management", icon: Activity },
        { name: "Support Tickets", href: "/admin/support", icon: LifeBuoy },
        { name: "System Health & DB", href: "/admin/health", icon: HardDrive },
        { name: "Master Audit Logs", href: "/admin/audit-logs", icon: FileClock },
        { name: "Settings", href: "/admin/settings", icon: Settings },
      ]
    }
  ];

  return (
    <div className="flex min-h-screen bg-[#0a0a0f] text-gray-200 font-sans">
      {/* Sidebar */}
      <aside className="w-64 bg-[#111118] border-r border-gray-800 flex flex-col">
        <div className="p-6">
          <h1 className="text-2xl font-black text-white tracking-wider">
            LUDOX <span className="text-neon-pink">ADMIN</span>
          </h1>
        </div>
        
        <nav className="flex-1 px-4 space-y-6 mt-4 overflow-y-auto pb-4 custom-scrollbar">
          {modules.map((module) => (
            <div key={module.title}>
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-2 px-4">{module.title}</p>
              <div className="space-y-1">
                {module.items.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link key={item.name} href={item.href} className={`flex items-center gap-3 px-4 py-2 rounded-lg transition-colors text-sm ${active ? (item.name === "Emergency Controls" ? "bg-red-500/20 text-red-500 font-bold border border-red-500/30" : "bg-neon-purple/20 text-neon-purple font-bold border border-neon-purple/30") : (item.name === "Emergency Controls" ? "text-red-400/70 hover:text-red-400 hover:bg-gray-800" : "text-gray-400 hover:text-white hover:bg-gray-800")}`}>
                      <Icon size={18} />
                      {item.name}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>        <div className="p-4 border-t border-gray-800">
          <button onClick={() => { if (auth) signOut(auth); }} className="flex items-center gap-3 text-gray-500 hover:text-red-400 w-full px-4 py-2">
            <LogOut size={18} /> Logout
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
