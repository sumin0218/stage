import { notFound } from "next/navigation";
import { callApi, type AdminSchoolDetail } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { AdminFrame } from "../../admin-frame";
import { CampusAddForm, CampusFold, DomainAddForm, DomainFold, RenameForm } from "./forms";

export const metadata = { title: "학교 상세 | STAGE Admin" };
export const dynamic = "force-dynamic";

// The school detail (UC-41), opened from S183. The mockup has no screen for it, so it uses S183's parts:
// the pair column, its rows and its forms. A campus or a domain row opens its own small form.
export default async function SchoolPage({ params }: { params: Promise<{ schoolId: string }> }) {
  const token = await requireToken();
  const { schoolId } = await params;
  const result = await callApi<AdminSchoolDetail>("GET", `/admin/schools/${encodeURIComponent(schoolId)}`, { token });
  leaveIfSignedOut(result);
  if (!result.ok) {
    if (["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"].includes(result.problem.code)) notFound();
    return (
      <AdminFrame title="학교 상세" back="/admin/schools">
        <div className="a-pair">
          <div>
            <h2>학교를 불러오지 못했습니다</h2>
            <p className="a-sub">잠시 뒤 다시 시도해 주세요.</p>
          </div>
        </div>
      </AdminFrame>
    );
  }
  const school = result.data;
  const clubs = school.campuses.reduce((sum, campus) => sum + campus.clubCount, 0);

  return (
    <AdminFrame title="학교 상세" back="/admin/schools">
      <div className="a-pair">
        <div>
          <h2>{school.name}</h2>
          <p className="a-sub">캠퍼스 {school.campuses.length}개 · 연결 동아리 {clubs}개</p>
          <h3>캠퍼스</h3>
          {school.campuses.map((campus) => <CampusFold key={campus.campusId} schoolId={school.schoolId} campus={campus} />)}
        </div>
        <CampusAddForm schoolId={school.schoolId} />
        <section className="a-section" aria-labelledby="domains">
          <h3 id="domains">메일 도메인</h3>
          {school.emailDomains.length === 0 ? (
            <p className="a-empty">메일 도메인이 없어 이 학교로는 신청할 수 없습니다.</p>
          ) : (
            school.emailDomains.map((domain) => (
              <DomainFold key={domain.domain} schoolId={school.schoolId} domain={domain} campuses={school.campuses} />
            ))
          )}
          <DomainAddForm schoolId={school.schoolId} campuses={school.campuses} />
        </section>
        <RenameForm schoolId={school.schoolId} name={school.name} />
      </div>
    </AdminFrame>
  );
}
