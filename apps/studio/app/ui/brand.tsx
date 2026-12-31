import { Logo } from "@stage/ui";
import Link from "next/link";

// The logo with the STUDIO tag, linking to the studio home.
export function StudioBrand() {
  return (
    <Link href="/" className="s-brand" aria-label="STAGE STUDIO 홈">
      <Logo />
      <b className="s-tag" aria-hidden="true">STUDIO</b>
    </Link>
  );
}
