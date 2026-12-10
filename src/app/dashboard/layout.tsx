import Navigation from "@/components/Navigation";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh kgf-app-shell text-white transition-colors duration-300">
      <Navigation />
      <main className="md:ml-20 lg:ml-64 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] md:pt-6 lg:pt-8 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 lg:pb-12 pl-[max(0.875rem,env(safe-area-inset-left,0px))] pr-[max(0.875rem,env(safe-area-inset-right,0px))] md:pl-6 md:pr-6 lg:pl-8 lg:pr-8">
        {children}
      </main>
    </div>
  );
}
