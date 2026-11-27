import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuroraBackdrop } from "@/components/AuroraBackdrop";
import { ToastProvider } from "@/components/ToastProvider";
import { AssistantCopilot } from "@/components/AssistantCopilot";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Aura Borealis · DevSecOps AI Engine",
  description:
    "Next-gen AIML DevSecOps SAST scanner, AI auto-remediation workbench, hybrid cache memory, and per-account cloud vault.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="relative min-h-full flex flex-col bg-[#020612] text-cyan-50 selection:bg-emerald-500/30 selection:text-emerald-100">
        <AuroraBackdrop />
        <ToastProvider>
          <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
          <AssistantCopilot />
        </ToastProvider>
      </body>
    </html>
  );
}
