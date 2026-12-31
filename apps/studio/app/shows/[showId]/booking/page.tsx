import { frameDay } from "../../../../lib/datetime";
import { Icon } from "../../../ui/icons";
import { allocationOf, bookingSummary, readInventory, readParticipants, staffCounts } from "../data";
import { ShowFrame, ShowRefused } from "../frame";
import { loadShow } from "../load";
import { Rows, type RowItem } from "../parts";
import { LockedScan } from "./scan";

export const metadata = { title: "예매·입장 | STAGE Studio" };
export const dynamic = "force-dynamic";

// The 예매·입장 tab (S121): booking and the day's entry in one place (D53). Booking settings open in a
// draft too; the lists, scanning, walk-ins and manual entries open after publishing (D42) and are not
// built yet (#133), so their rows are drawn locked and say why when pressed.
export default async function BookingTab({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const load = await loadShow(showId);
  if (!load.ok) return <ShowRefused forbidden={load.forbidden} me={load.me} />;
  const context = load.context;
  if (!context.free) {
    return (
      <ShowFrame context={context} tab="booking">
        <div className="s-body"><p className="s-notice-box">티켓 없는 공연에는 예매·입장 메뉴가 없습니다.</p></div>
      </ShowFrame>
    );
  }
  const [inventory, participants] = await Promise.all([readInventory(context), readParticipants(context)]);
  const set = inventory && inventory !== "none" ? inventory : undefined;
  const later = context.published ? "준비 중입니다." : "공연을 공개하면 열립니다.";
  const performer = set && allocationOf(set, "PERFORMER_INVITE");
  const guest = set && allocationOf(set, "GUEST_INVITE");
  const walkIn = set && allocationOf(set, "WALK_IN");
  const issued = set ? set.allocations.reduce((sum, row) => sum + row.validCount, 0) : undefined;
  const unused = (performer?.held ?? 0) + (guest?.held ?? 0);

  const booking: RowItem[] = [
    {
      label: "예매 설정",
      detail: set ? bookingSummary(set) : context.officer ? "정원과 예매 오픈 시각을 정해 주세요" : "임원진이 정합니다",
      href: context.officer && !context.ended ? `${context.href}/booking/settings` : undefined,
      locked: context.officer ? (context.ended ? "종료된 공연은 바꿀 수 없습니다." : undefined) : "예매 설정은 임원진이 합니다.",
    },
    {
      label: "초대 링크",
      detail: set ? `출연자 초대 ${performer?.allocation ?? 0}매 · 관계자 초대 ${guest?.allocation ?? 0}매` : "출연자와 관계자에게 보내는 티켓 링크",
      value: set ? `미사용 ${unused}` : undefined,
      locked: later,
    },
    {
      label: "예매 명단",
      detail: "이름, 연락처, 입장 상태를 표로 봅니다",
      value: issued === undefined ? undefined : `${issued}명`,
      locked: later,
    },
  ];
  const entry: RowItem[] = [
    { label: "현장 발급", detail: "이메일 없이 발급하고 바로 입장 처리합니다", value: walkIn ? `남은 ${walkIn.remaining}` : undefined, locked: later },
    { label: "수동 입장", detail: "서버 연결이 끊겼을 때 입장을 적어 둡니다", locked: later },
    { label: "입장 대조", detail: "적어 둔 입장을 연결이 돌아온 뒤 맞춥니다", locked: later },
    { label: "입장 현황", detail: "유형별 인원과 시간대별 추이", locked: later },
  ];
  const staff = participants && staffCounts(participants);
  return (
    <ShowFrame context={context} tab="booking">
      <div className="s-body s-two">
        <section className="s-main" aria-label="예매와 공연 당일 입장">
          <h2 className="s-h">예매</h2>
          <Rows rows={booking} />
          <h2 className="s-h" id="entry">공연 당일 입장 {context.show.startsAt && <small>{frameDay(context.show.startsAt)}</small>}</h2>
          <LockedScan reason={later}>
            <Icon name="scan" size={26} stroke={1.9} />
            <span><b>QR 검표 시작</b><small>관객 티켓의 QR을 읽어 입장 처리합니다</small></span>
            <Icon name="lock" size={18} stroke={1.9} />
          </LockedScan>
          <Rows rows={entry} />
        </section>
        {staff && (
          <aside className="s-side" aria-labelledby="day-staff">
            <h3 id="day-staff">당일 스태프</h3>
            <Rows rows={[{
              label: "스태프",
              detail: `임원진 ${staff.officers}명 · 추가한 부원 ${staff.added}명`,
              value: `${staff.total}명`,
              href: `${context.href}/participants#staff`,
            }]} />
            <p className="s-hint">스태프는 공연 당일 검표, 현장 발급, 수동 입장을 합니다. 임원진은 모두 스태프입니다.</p>
          </aside>
        )}
      </div>
    </ShowFrame>
  );
}
