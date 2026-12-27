import type { ReactNode } from "react";
// The style sheet also brings the typeface, Pretendard (docs/design/README.md, 글꼴).
import "@stage/ui/style.css";

export const metadata = { title: "STAGE | 공연" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
