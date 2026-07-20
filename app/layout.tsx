import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const imageUrl = new URL("/og.png", origin).toString();

  return {
    title: "Schedio — AI 자동화 일정",
    description: "오늘 실행되는 AI 자동화 일정과 문제 상황을 한눈에 확인하세요.",
    icons: {
      icon: "/favicon.svg",
      shortcut: "/favicon.svg",
    },
    openGraph: {
      title: "Schedio — AI 자동화 일정",
      description: "오늘 실행되는 AI 자동화 일정과 문제 상황을 한눈에 확인하세요.",
      images: [{ url: imageUrl, width: 1536, height: 1024, alt: "Schedio AI 자동화 일정 대시보드" }],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: "Schedio — AI 자동화 일정",
      description: "오늘 실행되는 AI 자동화 일정과 문제 상황을 한눈에 확인하세요.",
      images: [imageUrl],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
