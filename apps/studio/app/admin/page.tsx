import Link from "next/link";
import { notFound } from "next/navigation";
import { callApi, type Me } from "../../lib/api";
import { leaveIfSignedOut, requireToken } from "../../lib/auth";
import { AdminFrame, Chevron } from "./admin-frame";

export const metadata = { title: "관리자 홈 | STAGE Admin" };
export const dynamic = "force-dynamic";

// S208 (D45): the ADMIN home with its two menus. Anyone who is not a STAGE admin finds no such page (D14);
// the admin API checks again on every page behind it. 공연장 관리 (S185, #118) is not built yet, so its
// tile opens 학교 관리 (S183), which sits inside it, and says so.
export default async function AdminHome() {
  const token = await requireToken();
  const me = await callApi<Me>("GET", "/studio/me", { token });
  leaveIfSignedOut(me);
  if (!me.ok || !me.data.isStageAdmin) notFound();

  return (
    <AdminFrame title="관리자 홈" back="/" tag={false}>
      <section className="a-home" aria-labelledby="admin-home">
        <h2 id="admin-home">STAGE ADMIN</h2>
        <nav className="a-tiles" aria-labelledby="admin-home">
          <Link href="/admin/club-applications" className="a-tile">
            <b>동아리 등록 신청</b>
            <small>승인·반려 검토</small>
            <Chevron />
          </Link>
          <Link href="/admin/schools" className="a-tile">
            <b>공연장 관리</b>
            <small>지금은 학교 관리만</small>
            <Chevron />
          </Link>
        </nav>
      </section>
    </AdminFrame>
  );
}
