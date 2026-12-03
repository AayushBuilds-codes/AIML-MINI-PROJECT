import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ToastProvider } from "@/components/ToastProvider";
import { AssistantCopilot } from "@/components/AssistantCopilot";
import { PwaRegistrar } from "@/components/PwaRegistrar";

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
  metadataBase: new URL("https://miniproject22-27521.firebaseapp.com"),
  title: {
    default: "DevSecOps | Code Security Scanning & Patch Review",
    template: "%s | DevSecOps",
  },
  description:
    "Scan your code, group duplicate alerts, review syntax-checked security patches side by side, and export to VS Code.",
  keywords: [
    "DevSecOps",
    "SAST",
    "code security scanner",
    "patch review",
    "vulnerability triage",
    "SARIF",
  ],
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "DevSecOps",
    title: "DevSecOps — Fewer alerts. Faster fixes.",
    description:
      "Scan your code, group duplicate alerts, and review suggested security fixes before applying them.",
    images: [
      {
        url: "/icons/icon-512.png",
        width: 512,
        height: 512,
        alt: "DevSecOps logo",
      },
    ],
  },
  twitter: {
    card: "summary",
    title: "DevSecOps — Fewer alerts. Faster fixes.",
    description:
      "Scan your code, group duplicate alerts, and review suggested security fixes before applying them.",
    images: ["/icons/icon-512.png"],
  },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "DevSecOps",
  },
};

export const viewport: Viewport = {
  themeColor: "#1d4ed8",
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
        className="relative min-h-full flex flex-col bg-[var(--background)] text-sm text-[var(--foreground)] selection:bg-blue-500/20"
      >
        <ThemeProvider>
          <ToastProvider>
            <PwaRegistrar />
            <div className="relative z-10 flex min-h-screen flex-col">{children}</div>
            <AssistantCopilot />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
