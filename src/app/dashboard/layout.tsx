export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh kgf-app-shell text-white flex justify-center transition-colors duration-300">
      <div className="w-full max-w-[576px] min-h-dvh kgf-app-shell relative md:border-x md:border-white/10 shadow-[0_0_50px_rgba(0,0,0,0.75)] flex flex-col">
        {children}
      </div>
    </div>
  );
}
