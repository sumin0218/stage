import { clubGenreNames } from "@stage/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { stamp } from "../../../../lib/datetime";
import { objectParticle } from "../../../../lib/korean";
import { applicationStatuses } from "../../../../lib/labels";
import { AdminFrame } from "../../admin-frame";
import { ApproveForm } from "./decision";
import { loadApplication } from "./load";

export const metadata = { title: "등록 신청 검토 | STAGE Admin" };
export const dynamic = "force-dynamic";

// S180 (UC-30 step 3): the admin reads the application, checks the school email domain and the links,
// then approves it here or rejects it with a reason (S181). A decided application shows its decision.
export default async function ApplicationPage({ params, searchParams }: {
  params: Promise<{ applicationId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { applicationId } = await params;
  const { result: done } = await searchParams;
  const result = await loadApplication(applicationId);
  if (!result.ok) {
    return (
      <AdminFrame title="등록 신청 검토" back="/admin/club-applications">
        <div className="a-pair">
          <div>
            <h2 className="a-title">신청을 불러오지 못했습니다</h2>
            <p className="a-sub">잠시 뒤 다시 시도해 주세요.</p>
          </div>
        </div>
      </AdminFrame>
    );
  }
  const application = result.data;
  const pagePath = `/admin/club-applications/${encodeURIComponent(application.applicationId)}`;

  return (
    <AdminFrame title="등록 신청 검토" back="/admin/club-applications" pill={applicationStatuses[application.status]}>
      <div className="a-pair">
        <div>
          <h2 className="a-title">{application.name}</h2>
          <p className="a-sub">
            {application.applicant.name} · <span className="email">{application.applicant.email}</span>
          </p>
          <dl className="a-kvs a-kvs-lined">
            <Row label="동아리">
              {application.name} <span className="email">/{application.slug}</span>
            </Row>
            {/* 정할 것 26: the genre stays once approved, so the admin checks it too. */}
            <Row label="장르">{clubGenreNames[application.genre]}</Row>
            <Row label="학교">{application.schoolName}</Row>
            <Row label="학교 메일"><span className="email">{application.schoolEmail}</span></Row>
            <Row label="홈페이지"><External href={application.homepageUrl} /></Row>
            <Row label="인스타그램"><External href={application.instagramUrl} /></Row>
            {application.presidentPostLink && (
              <Row label="회장 소개 게시물"><External href={application.presidentPostLink} /></Row>
            )}
            <Row label="신청 일시">{stamp(application.createdAt)}</Row>
            <Row label="소개">{application.description ?? "없음"}</Row>
            <Row label="신청 메모" lines>{application.note}</Row>
            {application.previousApplicationId && (
              <Row label="이전 신청">
                <Link href={`/admin/club-applications/${encodeURIComponent(application.previousApplicationId)}`}>
                  반려된 신청 보기
                </Link>
              </Row>
            )}
          </dl>
        </div>

        {application.status === "PENDING" ? (
          <section className="a-section a-cool" aria-labelledby="review">
            <h3 id="review">승인 전 확인</h3>
            <p className="a-sub">학교 메일 도메인과 학교가 일치하는지, 홈페이지나 인스타그램에 신청자의 직책이 나오는지 살펴보세요.</p>
            <p className="a-note">
              {application.name}{objectParticle(application.name)} 등록하시겠습니까?
              <br />
              {application.applicant.name}님이 대표가 됩니다. 승인 후에는 되돌릴 수 없습니다.
            </p>
            <ApproveForm applicationId={application.applicationId} />
            <p className="s-link-line">
              <Link href="/admin/club-applications" className="s-link">취소</Link>
            </p>
            <Link href={`${pagePath}/reject`} className="s-gray">반려하기</Link>
          </section>
        ) : (
          <section className="a-section a-cool" aria-labelledby="decided">
            <h3 id="decided">결정</h3>
            {done === "approved" && application.status === "APPROVED" && (
              <p role="status" className="s-status">
                {application.name}{objectParticle(application.name)} 등록했습니다. {application.applicant.name}님이 대표가 됐고, 결과
                메일을 보냅니다.
              </p>
            )}
            {done === "rejected" && application.status === "REJECTED" && (
              <p role="status" className="s-status">반려했습니다. 신청자에게 사유를 담은 결과 메일을 보냅니다.</p>
            )}
            <dl className="a-kvs a-kvs-lined">
              <Row label="결과">{applicationStatuses[application.status]}</Row>
              <Row label="결정 일시">{application.decidedAt ? stamp(application.decidedAt) : "없음"}</Row>
              <Row label="결정한 관리자">{application.decidedBy?.name ?? "없음"}</Row>
              {application.rejectReason && <Row label="반려 사유" lines>{application.rejectReason}</Row>}
            </dl>
            {application.clubId && (
              <Link href={`/admin/clubs/${encodeURIComponent(application.clubId)}/school`} className="s-gray">
                동아리 학교 연결
              </Link>
            )}
            <p className="s-link-line">
              <Link href="/admin/club-applications" className="s-link">신청 목록으로</Link>
            </p>
          </section>
        )}
      </div>
    </AdminFrame>
  );
}

function Row({ label, lines, children }: { label: string; lines?: boolean; children: ReactNode }) {
  return (
    <div className="a-kv">
      <dt>{label}</dt>
      <dd className={lines ? "a-lines" : undefined}>{children}</dd>
    </div>
  );
}

// An application filed before migration 0014 had one official link, so one of the two may be empty (D51).
// The address is shown without its scheme, as in the mockup.
function External({ href }: { href: string | null }) {
  if (!href) return <>없음</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="email">
      {href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
    </a>
  );
}
