import type { ReactNode } from "react";
import "@stage/ui/style.css";

export const metadata = { title: "STAGE Studio | 공연 관리" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ko"><body>{children}</body></html>;
}
