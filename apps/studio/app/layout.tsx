import { Noto_Sans_KR } from "next/font/google";
import type { ReactNode } from "react";
import "@stage/ui/style.css";

// The one typeface of the design language (docs/design/README.md, 글꼴), hosted with the app.
// It is a variable font, so headings take weight 900 from the same file.
const notoSansKr = Noto_Sans_KR({ subsets: ["latin"], variable: "--font-noto-kr" });

export const metadata = { title: "STAGE Studio | 공연 관리" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className={notoSansKr.variable}>
      <body>{children}</body>
    </html>
  );
}
