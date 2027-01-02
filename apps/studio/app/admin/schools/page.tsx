import { notFound } from "next/navigation";
import { callApi, type AdminSchool } from "../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../lib/auth";
import { AdminFrame, AdminRow } from "../admin-frame";
import { SchoolCreateForm } from "./forms";

export const metadata = { title: "학교 관리 | STAGE Admin" };
export const dynamic = "force-dynamic";

// S183 (UC-41): find a school in the list seeded from the public data, and register one it lacks.
// Without a search the page lists the schools that clubs are linked to. The admin API answers 403 to
// anyone else, and the page then looks like one that does not exist (D14).
export default async function SchoolsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const token = await requireToken();
  const q = ((await searchParams).q ?? "").trim().slice(0, 60);
  const result = await callApi<AdminSchool[]>("GET", q ? `/admin/schools?q=${encodeURIComponent(q)}` : "/admin/schools", { token });
  leaveIfSignedOut(result);
  if (!result.ok && result.problem.code === "FORBIDDEN") notFound();
  const schools = result.ok ? (q ? result.data : result.data.filter((school) => school.clubCount > 0)) : [];

  return (
    <AdminFrame title="학교 목록" back="/admin">
      <div className="a-pair">
        <div>
          <h2>학교 관리</h2>
          <p className="a-sub">STAGE 관리자</p>
          <form role="search" action="/admin/schools">
            <label className="s-label">
              검색
              <input className="s-input" type="search" name="q" defaultValue={q} maxLength={60} placeholder="학교 이름" />
            </label>
          </form>
          {!result.ok ? (
            <p className="a-empty" role="alert">지금은 학교 목록을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요.</p>
          ) : schools.length === 0 ? (
            <p className="a-empty">
              {q ? "찾는 학교가 없습니다. 아래에서 등록해 주세요." : "동아리가 연결된 학교가 없습니다. 학교 이름으로 찾아 주세요."}
            </p>
          ) : (
            <ul className="a-rows" aria-label={q ? `${q} 검색 결과` : "동아리가 연결된 학교"}>
              {schools.map((school) => (
                <li key={school.schoolId}>
                  <AdminRow
                    href={`/admin/schools/${encodeURIComponent(school.schoolId)}`}
                    title={school.name}
                    meta={`연결 동아리 ${school.clubCount}개${school.campusCount > 1 ? ` · 캠퍼스 ${school.campusCount}개` : ""}`}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <SchoolCreateForm />
      </div>
    </AdminFrame>
  );
}
