import Navigation from "@/components/Navigation";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#0f0f13]">
      <Navigation />
      <div className="md:ml-64 p-4 md:p-8 pb-24 md:pb-8">
        {children}
      </div>
    </div>
  );
}
