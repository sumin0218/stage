import { TicketCard } from "@stage/ui";
import Link from "next/link";
import { requireToken } from "../../../lib/auth";
import { LogoutButton } from "../../logout-button";
import { Crumbs, Shell } from "../../shell";
import { ClubForm } from "./club-form";

export const metadata = { title: "동아리 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

export default async function NewClubPage() {
  await requireToken();
  return (
    <Shell actions={<LogoutButton />} width="form">
      <Crumbs items={[{ href: "/", label: "스튜디오 홈" }]} />
      <TicketCard tone="purple" title="동아리 만들기" mascot="speaker">
        <p className="form-note">만든 계정이 첫 동아리 관리자가 돼요. 구성원은 만든 뒤 이메일로 추가해요.</p>
        <ClubForm />
      </TicketCard>
      <p className="form-links"><Link href="/">스튜디오 홈으로</Link></p>
    </Shell>
  );
}
