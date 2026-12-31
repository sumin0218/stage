import { ColorCard } from "@stage/ui";
import Link from "next/link";
import { callApi, type MyClubApplication } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { schoolCheck } from "../../../lib/cookies";
import { formatShowTime } from "../../../lib/datetime";
import { applicationStatuses } from "../../../lib/labels";
import { LogoutButton } from "../../logout-button";
import { Crumbs, Shell } from "../../shell";
import { ApplicationStep, SchoolCodeStep, SchoolEmailStep, Steps } from "./steps";

export const metadata = { title: "동아리 등록 신청 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-30 for the applicant. A pending application is shown instead of the form: an account has one at
// a time (R42). Otherwise the step comes from the httpOnly school check cookies, so a reload stays on
// it. Decided applications stay below with their result and, for a rejection, its reason.
export default async function ApplyPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const token = await requireToken();
  const { expired } = await searchParams;
  const mine = await callApi<MyClubApplication[]>("GET", "/studio/club-applications", { token });
  leaveIfSignedOut(mine);
  const applications = mine.ok ? mine.data : [];
  const pending = applications.find((application) => application.status === "PENDING");
  const decided = applications.filter((application) => application.status !== "PENDING");
  const check = await schoolCheck.read();
  const step = !check ? 1 : check.verificationToken ? 3 : 2;

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }]} />
      {!mine.ok ? (
        <div className="page-head">
          <h1>동아리 등록 신청</h1>
          <p className="lead">지금은 신청 내역을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        </div>
      ) : pending ? (
        <PendingCard application={pending} />
      ) : (
        <>
          <Steps current={step} />
          {!check ? (
            <SchoolEmailStep expired={expired === "1"} />
          ) : check.verificationToken ? (
            <ApplicationStep email={check.email} />
          ) : (
            <SchoolCodeStep email={check.email} />
          )}
        </>
      )}

      {decided.length > 0 && (
        <section className="panel" aria-labelledby="past-applications">
          <h2 id="past-applications" className="section-title">지난 신청</h2>
          <ul className="member-list">
            {decided.map((application) => (
              <li key={application.applicationId} className="member">
                <div className="member-top">
                  <span className="member-name">{application.name}</span>
                  <span className="tag">{applicationStatuses[application.status]}</span>
                </div>
                <span className="member-email email">/{application.slug}</span>
                {application.status === "REJECTED" && (
                  <p className="form-note">반려 이유: {application.rejectReason}</p>
                )}
                {application.status === "APPROVED" && application.clubId && (
                  <p className="form-note">
                    <Link href={`/clubs/${encodeURIComponent(application.clubId)}`}>동아리로 가기</Link>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="form-links"><Link href="/">스튜디오 홈으로</Link></p>
    </Shell>
  );
}

function PendingCard({ application }: { application: MyClubApplication }) {
  return (
    <ColorCard tone="yellow" title="신청을 받았어요" mascot="ticket">
      <p className="form-note">
        STAGE 관리자가 학교 메일과 공식 SNS를 확인한 뒤 승인하거나 반려해요. 결과는 계정 이메일로 알려 드려요. 결정이
        나기 전에는 새로 신청할 수 없어요.
      </p>
      <dl className="facts">
        <div>
          <dt>동아리 이름</dt>
          <dd>{application.name}</dd>
        </div>
        <div>
          <dt>동아리 주소</dt>
          <dd className="email">{application.slug}</dd>
        </div>
        <div>
          <dt>학교</dt>
          <dd>{application.schoolName}</dd>
        </div>
        <div>
          <dt>신청한 때</dt>
          <dd>{formatShowTime(application.createdAt)}</dd>
        </div>
        <div className="fact-wide">
          <dt>학교 메일</dt>
          <dd className="email">{application.schoolEmail}</dd>
        </div>
        <div className="fact-wide">
          <dt>홈페이지</dt>
          <dd className="email">{application.homepageUrl ?? "없음"}</dd>
        </div>
        <div className="fact-wide">
          <dt>인스타그램</dt>
          <dd className="email">{application.instagramUrl ?? "없음"}</dd>
        </div>
      </dl>
    </ColorCard>
  );
}
