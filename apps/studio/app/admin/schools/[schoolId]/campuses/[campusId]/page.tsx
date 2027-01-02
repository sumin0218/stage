import { notFound } from "next/navigation";
import { callApi, type AdminSchoolDetail, type Department } from "../../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../../lib/auth";
import { AdminFrame } from "../../../../admin-frame";
import { DepartmentAddForm, DepartmentFold } from "./forms";

export const metadata = { title: "학과 목록 | STAGE Admin" };
export const dynamic = "force-dynamic";

// UC-41 step 5: a campus's department list (R63, ADR 0017), opened from a campus on the school detail.
// The mockup has no screen for it, so it uses S183's parts: the search field, one fold per row and the
// add form. The list is read through the account route the affiliation picker uses, so the admin sees
// what students pick from.
export default async function DepartmentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ schoolId: string; campusId: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const token = await requireToken();
  const { schoolId, campusId } = await params;
  const q = ((await searchParams).q ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const back = `/admin/schools/${encodeURIComponent(schoolId)}`;
  const [school, listed] = await Promise.all([
    callApi<AdminSchoolDetail>("GET", `/admin/schools/${encodeURIComponent(schoolId)}`, { token }),
    callApi<Department[]>("GET", `/studio/campuses/${encodeURIComponent(campusId)}/departments`, { token }),
  ]);
  leaveIfSignedOut(school);
  leaveIfSignedOut(listed);
  if (!school.ok && ["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"].includes(school.problem.code)) notFound();
  const campus = school.ok ? school.data.campuses.find((row) => row.campusId === campusId) : undefined;
  if (school.ok && !campus) notFound();
  if (!school.ok || !campus || !listed.ok) {
    return (
      <AdminFrame title="학과 목록" back={back}>
        <div className="a-pair">
          <div>
            <h2>학과 목록을 불러오지 못했습니다</h2>
            <p className="a-sub">잠시 뒤 다시 시도해 주세요.</p>
          </div>
        </div>
      </AdminFrame>
    );
  }
  const all = listed.data;
  const shown = q ? all.filter((department) => department.name.toLowerCase().includes(q.toLowerCase())) : all;
  const path = `${back}/campuses/${encodeURIComponent(campusId)}`;

  return (
    <AdminFrame title="학과 목록" back={back}>
      <div className="a-pair">
        <div>
          <h2>{campus.name}</h2>
          <p className="a-sub">학과 {all.length}개</p>
          <form role="search" action={path}>
            <label className="s-label">
              검색
              <input className="s-input" type="search" name="q" defaultValue={q} maxLength={60} placeholder="학과 이름" />
            </label>
          </form>
          {shown.length === 0 ? (
            <p className="a-empty">{q ? "찾는 학과가 없습니다. 아래에서 더해 주세요." : "학과가 없습니다. 아래에서 더해 주세요."}</p>
          ) : (
            <section aria-label={q ? `${q} 검색 결과` : "학과"}>
              {shown.map((department) => (
                <DepartmentFold key={department.name} schoolId={schoolId} campusId={campusId} name={department.name} />
              ))}
            </section>
          )}
        </div>
        <DepartmentAddForm schoolId={schoolId} campusId={campusId} />
      </div>
    </AdminFrame>
  );
}
