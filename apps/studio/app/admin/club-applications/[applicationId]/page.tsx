import { clubGenreNames } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type AdminClubApplication } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { formatShowTime } from "../../../../lib/datetime";
import { applicationStatuses } from "../../../../lib/labels";
import { LogoutButton } from "../../../logout-button";
import { Crumbs, Shell } from "../../../shell";
import { Decision } from "./decision";

export const metadata = { title: "동아리 등록 신청 | STAGE 관리" };
export const dynamic = "force-dynamic";

// UC-30 step 3: the admin checks the school email domain and the official link, then approves or
// rejects with a reason. Anyone who is not a STAGE admin sees a page that does not exist.
export default async function ApplicationPage({ params }: { params: Promise<{ applicationId: string }> }) {
  const { applicationId } = await params;
  const token = await requireToken();
  const result = await callApi<AdminClubApplication>(
    "GET", `/admin/club-applications/${encodeURIComponent(applicationId)}`, { token },
  );
  leaveIfSignedOut(result);
  if (!result.ok) {
    if (["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"].includes(result.problem.code)) notFound();
    return (
      <Shell actions={<LogoutButton />} width="form">
        <Crumbs items={[{ href: "/", label: "스튜디오 홈" }, { href: "/admin", label: "STAGE 관리" }]} />
        <div className="page-head">
          <h1>동아리 등록 신청</h1>
          <p className="lead">지금은 신청을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        </div>
      </Shell>
    );
  }
  const application = result.data;

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }, { href: "/admin", label: "STAGE 관리" }]} />
      <div className="page-head">
        <h1>{application.name}</h1>
        <p className="lead">
          <span className="tag">{applicationStatuses[application.status]}</span>{" "}
          {application.applicant.name}님이 {formatShowTime(application.createdAt)}에 신청했어요.
        </p>
      </div>

      <section className="panel" aria-labelledby="application">
        <h2 id="application" className="section-title">신청 내용</h2>
        <dl className="facts">
          <div>
            <dt>동아리 주소</dt>
            <dd className="email">{application.slug}</dd>
          </div>
          <div>
            <dt>학교</dt>
            <dd>{application.schoolName}</dd>
          </div>
          {/* 정할 것 26: the genre stays once approved, so the admin checks it too. */}
          <div>
            <dt>장르</dt>
            <dd>{clubGenreNames[application.genre]}</dd>
          </div>
          <div className="fact-wide">
            <dt>학교 메일</dt>
            <dd className="email">{application.schoolEmail}</dd>
          </div>
          <div className="fact-wide">
            <dt>홈페이지</dt>
            <dd className="email">
              <ExternalLink href={application.homepageUrl} />
            </dd>
          </div>
          <div className="fact-wide">
            <dt>인스타그램</dt>
            <dd className="email">
              <ExternalLink href={application.instagramUrl} />
            </dd>
          </div>
          <div className="fact-wide">
            <dt>소개</dt>
            <dd>{application.description ?? "없음"}</dd>
          </div>
          <div className="fact-wide">
            <dt>신청 메모</dt>
            <dd className="pre-line">{application.note}</dd>
          </div>
          <div className="fact-wide">
            <dt>신청한 계정</dt>
            <dd>
              {application.applicant.name} <span className="email">{application.applicant.email}</span>
            </dd>
          </div>
        </dl>
      </section>

      {application.status === "PENDING" ? (
        <section className="panel" aria-labelledby="decide">
          <h2 id="decide" className="section-title">결정</h2>
          <p className="form-note">
            학교 메일의 도메인이 학교와 맞는지, 공식 SNS에 동아리와 신청자의 직책이 보이는지 확인하세요. 결과는 신청자의
            계정 이메일로 보내요.
          </p>
          <Decision applicationId={application.applicationId} clubName={application.name} />
        </section>
      ) : (
        <section className="panel" aria-labelledby="decided">
          <h2 id="decided" className="section-title">결정</h2>
          <dl className="facts">
            <div>
              <dt>결과</dt>
              <dd>{applicationStatuses[application.status]}</dd>
            </div>
            <div>
              <dt>결정한 때</dt>
              <dd>{application.decidedAt ? formatShowTime(application.decidedAt) : "없음"}</dd>
            </div>
            <div className="fact-wide">
              <dt>결정한 관리자</dt>
              <dd>{application.decidedBy?.name ?? "없음"}</dd>
            </div>
            {application.rejectReason && (
              <div className="fact-wide">
                <dt>반려 이유</dt>
                <dd className="pre-line">{application.rejectReason}</dd>
              </div>
            )}
          </dl>
          <p className="panel-actions">
            <Link href="/admin" className="button button-quiet">신청 목록으로</Link>
          </p>
        </section>
      )}
    </Shell>
  );
}

// An application filed before migration 0014 had one official link, so one of the two may be empty (D51).
function ExternalLink({ href }: { href: string | null }) {
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">{href}</a> : <>없음</>;
}
