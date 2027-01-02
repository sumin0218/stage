import { clubGenreNames } from "@stage/ui";
import { redirect } from "next/navigation";
import { ClubCard } from "../../../../ui/club-card";
import { AdminFrame } from "../../../admin-frame";
import { RejectForm } from "../decision";
import { loadApplication } from "../load";

export const metadata = { title: "동아리 반려 | STAGE Admin" };
export const dynamic = "force-dynamic";

// S181 (UC-30 step 5): the reason the applicant will read. An application already decided goes back to
// its review, which shows the decision.
export default async function RejectPage({ params }: { params: Promise<{ applicationId: string }> }) {
  const { applicationId } = await params;
  const back = `/admin/club-applications/${encodeURIComponent(applicationId)}`;
  const result = await loadApplication(applicationId);
  if (!result.ok) {
    return (
      <AdminFrame title="동아리 반려" back={back}>
        <div className="a-pair">
          <div>
            <h2>신청을 불러오지 못했습니다</h2>
            <p className="a-sub">잠시 뒤 다시 시도해 주세요.</p>
          </div>
        </div>
      </AdminFrame>
    );
  }
  const application = result.data;
  if (application.status !== "PENDING") redirect(back);

  return (
    <AdminFrame title="동아리 반려" back={back}>
      <div className="a-pair">
        <div>
          <h2>반려 사유</h2>
          <p className="a-sub">{application.name} · {application.applicant.name}</p>
          <ClubCard
            seed={application.applicationId} slug={application.slug} name={application.name} flush
            line={`${application.schoolName} · ${clubGenreNames[application.genre]} 동아리`}
          />
        </div>
        <RejectForm applicationId={application.applicationId} back={back} />
      </div>
    </AdminFrame>
  );
}
