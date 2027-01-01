import { ShowPageView } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type ShowPage } from "../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../lib/auth";
import { formatShowTime } from "../../../../lib/datetime";
import { LogoutButton } from "../../../logout-button";
import { Crumbs, Shell } from "../../../shell";

export const metadata = { title: "공연 페이지 미리보기 | STAGE Studio" };
export const dynamic = "force-dynamic";

const notes = {
  DRAFT: "공개하기 전이라 이 공연의 참여자와 임원진만 볼 수 있어요.",
  PUBLISHED: "공개한 공연이라 관객도 이 페이지를 봐요.",
  ENDED: "종료된 공연의 페이지예요.",
};

// UC-07 step 2: the show page as audiences will see it, drafts included, for the show's
// participants and the officers of its club. The API gives the same ShowPage as the audience page,
// so nothing staff-only can show up here; the bar above the page is the studio's.
export default async function PreviewPage({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const token = await requireToken();
  const showHref = `/shows/${encodeURIComponent(showId)}`;
  const page = await callApi<ShowPage>("GET", `/studio/shows/${encodeURIComponent(showId)}/preview`, { token });
  leaveIfSignedOut(page);

  if (!page.ok) {
    if (page.problem.code === "NOT_FOUND" || page.problem.code === "VALIDATION_FAILED") notFound();
    return (
      <Shell actions={<LogoutButton />} width="form">
        <div className="page-head">
          <h1>공연 페이지 미리보기</h1>
          <p className="lead">
            {page.problem.code === "FORBIDDEN"
              ? "이 공연의 공연 참여자와 동아리 임원진만 미리 볼 수 있어요."
              : "지금은 미리보기를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
          </p>
        </div>
        <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }

  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }, { href: showHref, label: page.data.name }]} />
      <div className="preview-bar" role="note">
        <strong>미리보기</strong>
        <p>관객에게 보일 공연 페이지예요. {notes[page.data.phase === "ENDED" ? "ENDED" : page.data.status]} 비어 있는 칸은 관객 화면에 나오지 않아요.</p>
      </div>
      <ShowPageView page={page.data} formatTime={formatShowTime} />
      <p><Link href={showHref} className="button button-quiet">공연으로 돌아가기</Link></p>
    </Shell>
  );
}
