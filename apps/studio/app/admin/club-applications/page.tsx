import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type AdminClub, type AdminClubApplication, type ClubApplicationStatus } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { stamp } from "../../../lib/datetime";
import { applicationStatuses } from "../../../lib/labels";
import { Chevron } from "../../ui/tile";
import { AdminFrame } from "../admin-frame";

export const metadata = { title: "동아리 등록 신청 | STAGE Admin" };
export const dynamic = "force-dynamic";

const statuses: ClubApplicationStatus[] = ["PENDING", "APPROVED", "REJECTED"];

const listPath = (status: ClubApplicationStatus) =>
  status === "PENDING" ? "/admin/club-applications" : `/admin/club-applications?status=${status}`;

// The first letter on the round mark of a row. The mockup alternates two tones down the list.
const initial = (name: string) => Array.from(name.trim())[0] ?? "?";
const tone = (index: number) => (index % 2 === 1 ? "green" : undefined);

// S179 (UC-30, D45): the applications by state, oldest first, with the count of each state, then every
// club. The oldest waiting application is the one to review next. The admin API answers 403 to anyone
// else, and this page then looks like a page that does not exist (D14).
export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const token = await requireToken();
  const asked = (await searchParams).status;
  const status = statuses.find((value) => value === asked) ?? "PENDING";
  const applications = (value: ClubApplicationStatus) =>
    callApi<AdminClubApplication[]>("GET", `/admin/club-applications?status=${value}`, { token });
  const [pending, approved, rejected, clubs] = await Promise.all([
    applications("PENDING"),
    applications("APPROVED"),
    applications("REJECTED"),
    callApi<AdminClub[]>("GET", "/admin/clubs", { token }),
  ]);
  for (const result of [pending, approved, rejected, clubs]) {
    leaveIfSignedOut(result);
    if (!result.ok && result.problem.code === "FORBIDDEN") notFound();
  }
  const lists = { PENDING: pending, APPROVED: approved, REJECTED: rejected };
  const shown = lists[status];

  return (
    <AdminFrame title="STAGE 관리" back="/admin" pill="관리자">
      <div className="a-pair">
        <div>
          <h2 className="a-title">동아리 등록 신청</h2>
          <nav className="a-tabs" aria-label="신청 상태">
            {statuses.map((value) => {
              const list = lists[value];
              return (
                <Link key={value} href={listPath(value)} aria-current={value === status ? "page" : undefined}>
                  {applicationStatuses[value]} {list.ok ? list.data.length : ""}
                </Link>
              );
            })}
          </nav>
          <ul className="a-people a-applications">
            {!shown.ok ? (
              <li><p className="a-empty">지금은 신청을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요.</p></li>
            ) : shown.data.length === 0 ? (
              <li>
                <p className="a-empty">
                  {status === "PENDING" ? "확인을 기다리는 신청이 없습니다." : `${applicationStatuses[status]}한 신청이 없습니다.`}
                </p>
              </li>
            ) : (
              shown.data.map((application, index) => (
                <li key={application.applicationId}>
                  <Link href={`/admin/club-applications/${encodeURIComponent(application.applicationId)}`} className="a-person">
                    <span className="a-avatar" data-tone={tone(index)} aria-hidden="true">{initial(application.name)}</span>
                    <span>
                      {application.name}
                      <small>
                        {application.schoolName} · {application.applicant.name}
                        <br />
                        {stamp(application.createdAt, { year: false })}
                      </small>
                    </span>
                    {status === "PENDING" && index === 0 ? (
                      <span className="a-person-end a-review">검토<Chevron /></span>
                    ) : (
                      <span className="a-person-end">{applicationStatuses[application.status]}</span>
                    )}
                  </Link>
                </li>
              ))
            )}
          </ul>
        </div>

        <section className="a-section a-cool" aria-labelledby="admin-clubs">
          <h3 id="admin-clubs">
            등록된 동아리 {clubs.ok && <span className="a-count">{clubs.data.length}</span>}
          </h3>
          <ul className="a-people">
            {!clubs.ok ? (
              <li><p className="a-empty">지금은 동아리 목록을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요.</p></li>
            ) : clubs.data.length === 0 ? (
              <li><p className="a-empty">아직 등록된 동아리가 없습니다.</p></li>
            ) : (
              clubs.data.map((club, index) => (
                <li key={club.clubId}>
                  {/* The club's admin page is its school link (S184). */}
                  <Link href={`/admin/clubs/${encodeURIComponent(club.clubId)}/school`} className="a-person">
                    <span className="a-avatar" data-tone={tone(index)} aria-hidden="true">{initial(club.name)}</span>
                    <span>
                      {club.name}
                      <small>
                        대표 {club.president?.name ?? "없음"} · <span className="email">/{club.slug}</span>
                      </small>
                    </span>
                    <span className="a-person-end">{club.memberCount}명</span>
                  </Link>
                </li>
              ))
            )}
          </ul>
        </section>
      </div>
      <p className="a-foot">
        <Link href="/admin/schools" className="s-link">공연장과 학교 관리</Link>
      </p>
    </AdminFrame>
  );
}
