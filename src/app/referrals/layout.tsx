import DashboardLayout from "../dashboard/layout";

export default function ReferralsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <DashboardLayout>{children}</DashboardLayout>;
}

