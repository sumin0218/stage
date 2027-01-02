import { clubGenreNames } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type AdminClub, type AdminClubApplication, type ClubApplicationStatus } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { formatShowTime } from "../../lib/datetime";
import { applicationStatuses } from "../../lib/labels";
import { LogoutButton } from "../logout-button";
import { Crumbs, Shell } from "../shell";

export const metadata = { title: "STAGE 관리 | STAGE Studio" };
export const dynamic = "force-dynamic";

const statuses: ClubApplicationStatus[] = ["PENDING", "APPROVED", "REJECTED"];

// UC-30 for STAGE admins: the applications by status, oldest first, and every club. The admin API
// answers 403 to anyone else, and this page then looks like a page that does not exist (UC-30 예외 흐름).
export default async function AdminPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const token = await requireToken();
  const asked = (await searchParams).status;
  const status = statuses.find((value) => value === asked) ?? "PENDING";
  const [applications, clubs] = await Promise.all([
    callApi<AdminClubApplication[]>("GET", `/admin/club-applications?status=${status}`, { token }),
    callApi<AdminClub[]>("GET", "/admin/clubs", { token }),
  ]);
  for (const result of [applications, clubs]) {
    leaveIfSignedOut(result);
    if (!result.ok && result.problem.code === "FORBIDDEN") notFound();
  }

  return (
    <Shell actions={<LogoutButton />}>
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }]} />
      <div className="page-head">
        <h1>STAGE 관리</h1>
        <p className="lead">동아리 등록 신청을 확인해 승인하거나 반려해요.</p>
        {/* UC-41. The ADMIN home of the mockup (S208) with its cards comes with #133. */}
        <p className="panel-actions">
          <Link href="/admin/schools" className="button button-quiet">학교 관리</Link>
        </p>
      </div>

      <section className="panel" aria-labelledby="applications">
        <h2 id="applications" className="section-title">
          동아리 등록 신청
          {applications.ok && applications.data.length > 0 && (
            <span className="count-badge">{applications.data.length}<span className="sr-only">건</span></span>
          )}
        </h2>
        <nav aria-label="신청 상태" className="panel-actions">
          {statuses.map((value) => (
            <Link
              key={value} href={value === "PENDING" ? "/admin" : `/admin?status=${value}`}
              className={value === status ? "button" : "button button-quiet"}
              aria-current={value === status ? "page" : undefined}
            >
              {applicationStatuses[value]}
            </Link>
          ))}
        </nav>
        {!applications.ok ? (
          <p className="empty">지금은 신청을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        ) : applications.data.length === 0 ? (
          <p className="empty">{status === "PENDING" ? "확인을 기다리는 신청이 없어요." : "이 상태의 신청이 없어요."}</p>
        ) : (
          <ul className="member-list">
            {applications.data.map((application) => (
              <li key={application.applicationId} className="row-link">
                <div className="row-link-text">
                  <h3>
                    <Link
                      href={`/admin/club-applications/${encodeURIComponent(application.applicationId)}`}
                      className="row-link-title"
                    >
                      {application.name}
                    </Link>
                  </h3>
                  <span className="member-email email">/{application.slug}</span>
                  <span className="row-link-meta">
                    {application.schoolName} · {application.applicant.name} · {formatShowTime(application.createdAt)}
                  </span>
                  <span className="tag">{applicationStatuses[application.status]}</span>
                </div>
                <span className="arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22">
                    <path d="M5 12 H18 M13 6 L19 12 L13 18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="clubs">
        <h2 id="clubs" className="section-title">등록된 동아리 {clubs.ok ? `${clubs.data.length}곳` : ""}</h2>
        {!clubs.ok ? (
          <p className="empty">지금은 동아리 목록을 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요.</p>
        ) : clubs.data.length === 0 ? (
          <p className="empty">아직 등록된 동아리가 없어요.</p>
        ) : (
          <ul className="member-list">
            {clubs.data.map((club) => (
              <li key={club.clubId} className="member">
                <div className="member-top">
                  <span className="member-name">{club.name}</span>
                  <span className="tag">{clubGenreNames[club.genre]} · 구성원 {club.memberCount}명</span>
                </div>
                <span className="member-email email">/{club.slug}</span>
                <span className="form-note">대표 {club.president?.name ?? "없음"} · 학교 {club.campus?.name ?? "연결 전"}</span>
                <Link href={`/admin/clubs/${encodeURIComponent(club.clubId)}/school`} className="row-link-meta">
                  {club.campus ? "학교 바꾸기" : "학교 연결"}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  );
}
