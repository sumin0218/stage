import type { ReactNode } from "react";
import "@stage/ui/style.css";

export const metadata = { title: "STAGE | 공연" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="ko"><body>{children}</body></html>;
}
