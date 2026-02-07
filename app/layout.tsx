import type { Metadata } from "next";
import { Noto_Sans_SC, ZCOOL_KuaiLe } from "next/font/google";
import "./globals.css";

const bodyFont = Noto_Sans_SC({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "600", "700"],
});

const titleFont = ZCOOL_KuaiLe({
  variable: "--font-title",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "AI 狼人杀",
  description: "AI 与人类混合的私有狼人杀房间",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className={`${bodyFont.variable} ${titleFont.variable}`}>
        {children}
      </body>
    </html>
  );
}
