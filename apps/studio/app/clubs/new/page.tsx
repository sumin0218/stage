import { requireToken } from "../../../lib/auth";
import { LogoutButton } from "../../logout-button";
import { Shell } from "../../shell";
import { ClubForm } from "./club-form";

export const metadata = { title: "동아리 만들기 | STAGE Studio" };
export const dynamic = "force-dynamic";

export default async function NewClubPage() {
  await requireToken();
  return (
    <Shell actions={<LogoutButton />}>
      <h1>동아리 만들기</h1>
      <p className="lead">만든 계정이 첫 동아리 관리자가 돼요. 구성원은 만든 뒤 이메일로 추가해요.</p>
      <ClubForm />
    </Shell>
  );
}
