import DashboardLayout from "../dashboard/layout";

export default function MatchesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardLayout>{children}</DashboardLayout>;
}
