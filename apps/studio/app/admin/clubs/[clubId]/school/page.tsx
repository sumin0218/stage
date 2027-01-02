import { clubGenreNames, ShowScene, showLook } from "@stage/ui";
import { notFound } from "next/navigation";
import { callApi, type AdminClub, type Campus } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { AdminFrame } from "../../../admin-frame";
import { CampusLinkForm } from "./form";

export const metadata = { title: "학교 연결 | STAGE Admin" };
export const dynamic = "force-dynamic";

// S184 (UC-41, D56): a STAGE admin links a club to a campus, reading the school name and the mail
// domain of the application it was approved from. A club already linked can move to another campus.
// Without a link yet, the campuses the application's mail domain fits are chosen first.
export default async function ClubSchoolPage({ params }: { params: Promise<{ clubId: string }> }) {
  const token = await requireToken();
  const { clubId } = await params;
  const [club, campuses] = await Promise.all([
    callApi<AdminClub>("GET", `/admin/clubs/${encodeURIComponent(clubId)}`, { token }),
    callApi<Campus[]>("GET", "/admin/campuses", { token }),
  ]);
  for (const result of [club, campuses]) {
    leaveIfSignedOut(result);
    if (!result.ok && ["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"].includes(result.problem.code)) notFound();
  }
  if (!club.ok || !campuses.ok) {
    return (
      <AdminFrame title="학교 연결" back="/admin">
        <div className="a-pair">
          <div>
            <h2>동아리를 불러오지 못했습니다</h2>
            <p className="a-sub">잠시 뒤 다시 시도해 주세요.</p>
          </div>
        </div>
      </AdminFrame>
    );
  }
  const { data } = club;
  const suggested =
    data.campus?.campusId ??
    (data.applicationEmailDomain
      ? await callApi<Campus[]>("GET", `/studio/campuses?emailDomain=${encodeURIComponent(data.applicationEmailDomain)}`, { token }).then(
          (result) => (result.ok ? result.data[0]?.campusId : undefined),
        )
      : undefined);

  return (
    <AdminFrame title="학교 연결" back="/admin">
      <div className="a-pair">
        <div>
          <h2>학교와 동아리 연결</h2>
          <p className="a-sub">기존 신청서의 이름을 확인하세요.</p>
          <div className="a-club">
            <ShowScene scene={showLook(data.clubId).scene} />
            <div className="a-club-text">
              <small className="email">/{data.slug}</small>
              <b>{data.name}</b>
              <span>{data.campus?.name ?? "학교 연결 전"} · {clubGenreNames[data.genre]} 동아리</span>
            </div>
          </div>
          <dl className="a-kvs">
            <div className="a-kv">
              <dt>신청서</dt>
              <dd>{data.applicationSchoolName ?? "신청서 없음"}</dd>
            </div>
            {data.applicationEmailDomain && (
              <div className="a-kv">
                <dt>학교 메일</dt>
                <dd className="email">@{data.applicationEmailDomain}</dd>
              </div>
            )}
          </dl>
        </div>
        <CampusLinkForm clubId={data.clubId} campuses={campuses.data} selected={suggested ?? ""} />
      </div>
    </AdminFrame>
  );
}
