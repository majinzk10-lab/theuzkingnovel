import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Header } from "@/components/Header";
import { BottomNav } from "@/components/BottomNav";
import { ToastProvider } from "@/components/Toasts";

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
  themeColor: "#0b0d12",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <ToastProvider>
          <Header />
          <main className="mx-auto max-w-5xl px-3 pb-24 pt-4">{children}</main>
          <BottomNav />
        </ToastProvider>
      </body>
    </html>
  );
}
