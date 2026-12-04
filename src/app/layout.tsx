import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { StoreProvider } from "@/components/providers/store-provider";
import { SiteChrome } from "@/components/layout/site-chrome";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "vietnamese"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"),
  title: {
    default: "SneakerStore | Giày Sneaker & Thể Thao Chính Hãng",
    template: "%s | SneakerStore",
  },
  description:
    "SneakerStore — Website thương mại điện tử chuyên giày sneaker, giày chạy bộ và giày thời trang nam nữ hiện đại. Giao hàng toàn quốc, đổi size 14 ngày.",
  openGraph: {
    title: "SneakerStore | Giày Sneaker & Thể Thao Hiện Đại",
    description:
      "Khám phá bộ sưu tập giày sneaker, giày chạy bộ và thời trang nam nữ mới nhất tại SneakerStore.",
    type: "website",
    locale: "vi_VN",
    siteName: "SneakerStore",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={plusJakarta.variable}>
      <body className="min-h-screen bg-[#fafafa] text-zinc-950 antialiased">
        <StoreProvider>
          <SiteChrome>{children}</SiteChrome>
        </StoreProvider>
      </body>
    </html>
  );
}
