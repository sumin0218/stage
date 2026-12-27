import { ColorCard } from "@stage/ui";
import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Club, type Me } from "../../../../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../../../../lib/auth";
import { LogoutButton } from "../../../../logout-button";
import { Crumbs, Shell } from "../../../../shell";
import { ShowCreateForm } from "./show-create-form";

export const metadata = { title: "공연 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

// UC-04. Only the president makes a show (D9). The club and the account's role are read first so
// anyone else learns it before filling in the form; the API checks the role again when the show is made.
export default async function NewShowPage({ params }: { params: Promise<{ clubId: string }> }) {
  const { clubId } = await params;
  const token = await requireToken();
  const [club, me] = await Promise.all([
    callApi<Club>("GET", `/studio/clubs/${encodeURIComponent(clubId)}`, { token }),
    callApi<Me>("GET", "/studio/me", { token }),
  ]);
  for (const result of [club, me]) leaveIfSignedOut(result);
  const president = me.ok && me.data.clubs.some((mine) => mine.clubId === clubId && mine.role === "PRESIDENT");
  if (!club.ok || !president) {
    if (!club.ok && (club.problem.code === "NOT_FOUND" || club.problem.code === "VALIDATION_FAILED")) notFound();
    const refused = club.ok || club.problem.code === "FORBIDDEN";
    return (
      <Shell actions={<LogoutButton />} width="form">
        <div className="page-head">
          <h1>공연 만들기</h1>
          <p className="lead">
            {refused
              ? "동아리 대표만 공연을 만들 수 있어요. 공연이 필요하면 대표에게 요청하세요."
              : "지금은 동아리를 불러올 수 없어요. 잠시 뒤 다시 시도해 주세요."}
          </p>
        </div>
        <p><Link href="/" className="button button-quiet">스튜디오 홈으로</Link></p>
      </Shell>
    );
  }
  const clubPath = `/clubs/${encodeURIComponent(club.data.clubId)}`;
  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }, { href: clubPath, label: club.data.name }]} />
      <ColorCard tone="yellow" title="공연 만들기" mascot="mic">
        <p className="form-note">
          {club.data.name}의 공연을 작성 중 상태로 만들어요. 만든 계정이 이 공연의 공연 대표가 돼요.
        </p>
        <ShowCreateForm clubId={club.data.clubId} />
      </ColorCard>
      <p className="form-links"><Link href={clubPath}>동아리로 돌아가기</Link></p>
    </Shell>
  );
}
