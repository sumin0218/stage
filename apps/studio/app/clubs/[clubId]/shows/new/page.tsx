import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { callApi, type Club, type Me } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { LocalHead, StudioHead } from "../../../../ui/studio-head";
import type { Step } from "./actions";
import { CreateWizard } from "./wizard";
import "./create.css";

export const metadata = { title: "공연 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// 공연 만들기 (UC-04, D40) in the confirmed mockup STAGE-All-v6: S114 기본 정보, S205 장소와 일시, S206 예매와
// 공개 범위 under one address, the step in the query. Only a president makes a show (D9), for one of the
// clubs they lead; the lead is not asked and starts as the president. The API checks the role again.
export default async function NewShowPage({ params, searchParams }: {
  params: Promise<{ clubId: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const [{ clubId }, { step }] = await Promise.all([params, searchParams]);
  const token = await requireToken();
  const me = await callApi<Me>("GET", "/studio/me", { token });
  leaveIfSignedOut(me);
  const account = me.ok ? me.data : undefined;
  const hosts = (account?.clubs ?? []).filter((club) => club.role === "PRESIDENT").map(({ clubId, name, genre }) => ({ clubId, name, genre }));
  const current: Step = step === "3" ? 3 : step === "2" ? 2 : 1;
  const back = current === 1 ? "/" : `/clubs/${encodeURIComponent(clubId)}/shows/new?step=${current - 1}`;

  if (!hosts.some((club) => club.clubId === clubId)) {
    // Not a president of this club: a club that is not there is not found; for any other the page says
    // who makes shows, or that the account could not be read.
    const club = account ? await callApi<Club>("GET", `/studio/clubs/${encodeURIComponent(clubId)}`, { token }) : undefined;
    if (club) leaveIfSignedOut(club);
    if (club && !club.ok && (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED")) notFound();
    return (
      <Frame me={account} back="/">
        <section className="s-create">
          <p className="s-create-refused">
            {account
              ? "동아리 대표만 공연을 만들 수 있습니다. 공연이 필요하면 대표에게 요청해 주세요."
              : "지금은 계정을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요."}
          </p>
          <Link href="/" className="s-cta">스튜디오 홈으로</Link>
        </section>
      </Frame>
    );
  }
  return (
    <Frame me={account} back={back}>
      <CreateWizard clubId={clubId} hosts={hosts} step={current} />
    </Frame>
  );
}

function Frame({ me, back, children }: { me: Me | undefined; back: string; children: ReactNode }) {
  return (
    <div className="s-app">
      <StudioHead me={me} />
      <LocalHead title="공연 만들기" back={back} />
      <main>{children}</main>
    </div>
  );
}
