import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Shell } from "@/components/Shell";
import { ToastProvider } from "@/components/Toasts";
import { RegisterServiceWorker } from "@/components/Offline";

export const metadata: Metadata = {
  title: "TheuzKingNovel — novels traduzidas pela comunidade",
  description:
    "Leitura gratuita de novels próprias, licenciadas, autorizadas ou em domínio público, com tradução e imagens assistidas por IA via NVIDIA.",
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
      </body>
    </html>
  );
}
