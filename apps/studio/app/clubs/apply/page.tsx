import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { callApi, type Campus, type Me, type MyClubApplication } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { schoolCheck } from "../../../lib/cookies";
import { AccountHeader } from "../../account-frame";
import { LocalHead, StudioHead } from "../../ui/studio-head";
import { ApplicationStep, ApplySteps, ReapplyForm, SchoolCodeStep, SchoolEmailStep } from "./steps";
import "./apply.css";

export const metadata = { title: "동아리 등록 신청 | STAGE Studio" };
export const dynamic = "force-dynamic";

type Search = { expired?: string; sent?: string; new?: string };

// UC-30 for the applicant, in the confirmed mockup (S092–S097, S113). The page shows where the
// latest application stands:
// - pending: S095 right after filing it, S113 afterwards. An account has one at a time (R42).
// - a school check in progress, or ?new: the steps S092, S093, S094, from the httpOnly cookies.
// - rejected: S096, to fix it and file it again (R54).
// - approved: S097.
// - none: the steps.
// R61: the campuses a school email may apply for. An empty list means the school left the list
// after the email was verified.
async function campusesFor(token: string, email: string): Promise<Campus[]> {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const result = await callApi<Campus[]>("GET", `/studio/campuses?emailDomain=${encodeURIComponent(domain)}`, { token });
  leaveIfSignedOut(result);
  return result.ok ? result.data : [];
}

export default async function ApplyPage({ searchParams }: { searchParams: Promise<Search> }) {
  const token = await requireToken();
  const { expired, sent, new: fresh } = await searchParams;
  const [mine, account] = await Promise.all([
    callApi<MyClubApplication[]>("GET", "/studio/club-applications", { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  leaveIfSignedOut(mine);
  leaveIfSignedOut(account);
  const me = account.ok ? account.data : undefined;

  if (!mine.ok) {
    return (
      <Frame me={me} title="동아리 등록">
        <div className="s-flow">
          <h2>신청 내역을 불러오지 못했습니다</h2>
          <p>잠시 뒤 다시 시도해 주세요.</p>
          <HomeLink />
        </div>
      </Frame>
    );
  }

  // The API gives the newest first.
  const [latest] = mine.data;
  const pending = mine.data.find((application) => application.status === "PENDING");
  if (pending) {
    return sent ? <Sent me={me} application={pending} /> : <Status me={me} application={pending} />;
  }

  const check = await schoolCheck.read();
  const startingOver = check || fresh !== undefined || expired !== undefined;
  if (!startingOver && latest?.status === "REJECTED") {
    return (
      <Frame me={me} title="반려된 신청" tag>
        <ReapplyForm application={latest} campuses={latest.campus ? [] : await campusesFor(token, latest.schoolEmail)} />
      </Frame>
    );
  }
  if (!startingOver && latest?.status === "APPROVED") return <Approved me={me} application={latest} />;

  if (check?.verificationToken) {
    return (
      <Frame me={me} title="동아리 등록">
        <ApplicationStep email={check.email} campuses={await campusesFor(token, check.email)} />
      </Frame>
    );
  }
  return (
    <Frame me={me}>
      <div className="s-auth">
        <ApplySteps current={check ? 2 : 1} />
        {check ? <SchoolCodeStep email={check.email} /> : <SchoolEmailStep expired={expired === "1"} />}
      </div>
    </Frame>
  );
}

// The PC head of the signed-in studio, then the page head: back and the title, or on the first two
// steps the brand with back as in the mockup. tag puts STUDIO at the right of the page head on a phone.
function Frame({ me, title, tag, children }: { me: Me | undefined; title?: string; tag?: boolean; children: ReactNode }) {
  return (
    <div className="s-app s-apply">
      <StudioHead me={me} />
      {title ? (
        <LocalHead title={title} back="/" end={tag && <b className="s-tag s-local-tag" aria-hidden="true">STUDIO</b>} />
      ) : (
        <AccountHeader back="/" />
      )}
      <main>{children}</main>
    </div>
  );
}

function HomeLink({ label = "스튜디오 홈으로" }: { label?: string }) {
  return <p className="s-link-line"><Link href="/" className="s-link">{label}</Link></p>;
}

function Mascot({ name }: { name: "received" | "approved" }) {
  return (
    <div className="s-mx">
      <Image src={`/flow/${name}.svg`} width={132} height={name === "received" ? 119 : 118} alt="" priority unoptimized />
    </div>
  );
}

// S095
function Sent({ me, application }: { me: Me | undefined; application: MyClubApplication }) {
  return (
    <Frame me={me} title="신청 완료">
      <div className="s-flow">
        <Mascot name="received" />
        <h2>신청을 접수했습니다</h2>
        <p>{application.name} · 검토 중</p>
        <Link href="/clubs/apply" className="s-cta">신청 현황 보기</Link>
        <HomeLink />
      </div>
    </Frame>
  );
}

// S113. The mockup's 검토 결과 미리보기 buttons only move between its sample screens, so they are left out.
function Status({ me, application }: { me: Me | undefined; application: MyClubApplication }) {
  return (
    <Frame me={me} title="등록 신청 현황">
      <div className="s-flow">
        <h2>{application.name}</h2>
        <dl className="s-kv">
          <div>
            <dt>신청 상태</dt>
            <dd>검토 중</dd>
          </div>
          <div>
            <dt>신청자</dt>
            <dd>{me?.account.name ?? ""}</dd>
          </div>
        </dl>
        <p>검토 후 계정 이메일로 알려드립니다.</p>
        <HomeLink label="내 동아리" />
      </div>
    </Frame>
  );
}

// S097. 다른 동아리 등록 신청 is not in the mockup: without it, an approved applicant could never file
// another club.
function Approved({ me, application }: { me: Me | undefined; application: MyClubApplication }) {
  const club = application.clubId ? `/clubs/${encodeURIComponent(application.clubId)}` : "/";
  return (
    <Frame me={me} title="등록 승인">
      <div className="s-flow">
        <Mascot name="approved" />
        <h2>{application.name} 등록 완료</h2>
        <p>첫 대표로 등록됐습니다.</p>
        <Link href={club} className="s-cta">동아리 관리</Link>
        <p className="s-link-line"><Link href="/clubs/apply?new=1" className="s-link">다른 동아리 등록 신청</Link></p>
      </div>
    </Frame>
  );
}
