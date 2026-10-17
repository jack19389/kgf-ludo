import DashboardLayout from "../dashboard/layout";

export default function WalletLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardLayout>{children}</DashboardLayout>;
}
