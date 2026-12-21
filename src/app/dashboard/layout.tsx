export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-[#e2e8f0] text-[#0f172a] flex justify-center">
      <div className="w-full max-w-[576px] min-h-dvh bg-[#f1f5f9] relative shadow-[0_0_40px_rgba(15,23,42,0.1)] flex flex-col">
        {children}
      </div>
    </div>
  );
}
