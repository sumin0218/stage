import Image from "next/image";
import type { ReactNode } from "react";
import type { Me } from "../../lib/api";
import { LocalHead, StudioHead } from "./studio-head";
import "./flow.css";

// The narrow pages of the signed-in studio (STAGE-All-v6): the PC head, then the page head with back and
// the title. tag puts STUDIO at the right of the page head on a phone, as the mockup does on S100 and S101.
export function FlowFrame({ me, title, back, tag, children }: {
  me: Me | undefined;
  title: string;
  back: string;
  tag?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="s-app">
      <StudioHead me={me} />
      <LocalHead title={title} back={back} end={tag && <b className="s-tag s-local-tag" aria-hidden="true">STUDIO</b>} />
      <main>{children}</main>
    </div>
  );
}

const mascots = {
  received: { file: "/flow/received.svg", height: 119, className: "" },
  approved: { file: "/flow/approved.svg", height: 118, className: "" },
  invite: { file: "/flow/invite.svg", height: 112, className: " s-mx-invite" },
};

// The mascot over a result or a choice, 132px wide. at says where it stands when not on top: "fix" between
// the text and a form (S096), "end" under the text (S101).
export function Mascot({ name, at }: { name: keyof typeof mascots; at?: "fix" | "end" }) {
  const mascot = mascots[name];
  return (
    <div className={`s-mx${mascot.className}${at ? ` s-mx-${at}` : ""}`}>
      <Image src={mascot.file} width={132} height={mascot.height} alt="" priority unoptimized />
    </div>
  );
}
