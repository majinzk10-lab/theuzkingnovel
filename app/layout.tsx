import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/Toasts";
import { RegisterServiceWorker } from "@/components/Offline";
import { Analytics } from "@vercel/analytics/next";

export const metadata: Metadata = {
  title: "TheuzKingNovel — novels, mangás e manhwas gratuitos",
  description:
    "Leitura gratuita de novels, mangás, manhwas e manhuas próprios, licenciados, autorizados ou em domínio público. Tradução pelo navegador e capa gerada por IA.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#121218",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <RegisterServiceWorker />
        <ToastProvider>
          <Shell>{children}</Shell>
        </ToastProvider>
        <Analytics />
      </body>
    </html>
  );
}
