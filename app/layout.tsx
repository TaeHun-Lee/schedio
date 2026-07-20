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
    title: "Schedio — 결과가 다음 실행을 바꾸는 AI 자동화",
    description: "예약 프롬프트의 구조화 결과를 확인하고 사용자 결정을 다음 실행 메모리에 반영하세요.",
    icons: {
      icon: "/favicon.svg",
      shortcut: "/favicon.svg",
    },
    openGraph: {
      title: "Schedio — 결과가 다음 실행을 바꾸는 AI 자동화",
      description: "예약 프롬프트의 구조화 결과를 확인하고 사용자 결정을 다음 실행 메모리에 반영하세요.",
      images: [{ url: imageUrl, width: 1536, height: 1024, alt: "Schedio AI 자동화 일정 대시보드" }],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: "Schedio — 결과가 다음 실행을 바꾸는 AI 자동화",
      description: "예약 프롬프트의 구조화 결과를 확인하고 사용자 결정을 다음 실행 메모리에 반영하세요.",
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
