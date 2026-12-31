import type { ReactNode } from "react";
// The style sheet also brings the typeface, Pretendard (docs/design/README.md, 글꼴).
import "@stage/ui/style.css";
import "./show-schedule.css";
// STUDIO v6 tokens and parts, after the shared sheet so they win at equal specificity.
import "./studio.css";

export const metadata = { title: "STAGE Studio | 공연 관리" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
