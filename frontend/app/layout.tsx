import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { AuroraBackdrop } from "@/components/AuroraBackdrop";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ToastProvider } from "@/components/ToastProvider";
import { AssistantCopilot } from "@/components/AssistantCopilot";

const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-ibm-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-ibm-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "DevSecOps | Security overview",
  description:
    "Signal deduplication, prioritized security alert queue, AI-assisted patch review, and Firebase-authenticated DevSecOps workspace.",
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
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <body
        suppressHydrationWarning
        className="relative min-h-full flex flex-col bg-[var(--background)] text-[var(--foreground)] selection:bg-teal-500/20"
      >
        <ThemeProvider>
          <AuroraBackdrop />
          <ToastProvider>
            <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
            <AssistantCopilot />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
