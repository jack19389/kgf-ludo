"use client";

import dynamic from "next/dynamic";

const Toaster = dynamic(
  () => import("react-hot-toast").then((m) => m.Toaster),
  { ssr: false }
);
const SingleToastLimiter = dynamic(() => import("./SingleToastLimiter"), {
  ssr: false,
});

export default function AppToaster() {
  return (
    <>
      <SingleToastLimiter limit={1} />
      <Toaster
        position="top-center"
        toastOptions={{
          duration: 3500,
          style: {
            background: "#1a1a24",
            color: "#fff",
            border: "1px solid rgba(255,255,255,0.1)",
          },
        }}
      />
    </>
  );
}
