import { toLocalInput } from "../../../../../lib/datetime";
import { readInventory, readLineup } from "../../data";
import { ShowFrame, ShowRefused } from "../../frame";
import { loadShow } from "../../load";
import { BookingForm, type QuotaRow } from "./form";

export const metadata = { title: "예매 설정 | STAGE Studio" };
export const dynamic = "force-dynamic";

// 예매 설정 (S129): the booking way and open time, the capacity and its four allocations, and the
// invite limit of each performer (UC-08). Officers set it, in a draft too (D42); the API checks again.
export default async function BookingSettings({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const load = await loadShow(showId);
  if (!load.ok) return <ShowRefused forbidden={load.forbidden} me={load.me} />;
  const context = load.context;
  const back = `${context.href}/booking`;
  const refused = !context.officer
    ? "예매 설정은 임원진이 합니다."
    : !context.free
      ? "티켓 없는 공연에는 예매 설정이 없습니다."
      : context.ended
        ? "종료된 공연은 바꿀 수 없습니다."
        : undefined;
  if (refused) {
    return (
      <ShowFrame context={context} tab="booking" title="예매 설정" back={back}>
        <div className="s-body"><p className="s-notice-box">{refused}</p></div>
      </ShowFrame>
    );
  }
  const [inventory, lineup] = await Promise.all([readInventory(context), readLineup(context)]);
  if (inventory === undefined) {
    return (
      <ShowFrame context={context} tab="booking" title="예매 설정" back={back}>
        <div className="s-body"><p className="s-notice-box">지금은 예매 설정을 불러올 수 없습니다. 잠시 뒤 다시 시도해 주세요.</p></div>
      </ShowFrame>
    );
  }
  const set = inventory === "none" ? undefined : inventory;
  // The saved limits name every performer in the lineup and those taken out who still hold a limit.
  // Before the first save the lineup gives the rows, all at 0.
  const quotas: QuotaRow[] = set
    ? set.inviteQuotas.map((row) => ({
      artistId: row.artistId,
      name: row.name,
      quota: row.quota,
      inLineup: lineup ? lineup.some((artist) => artist.artistId === row.artistId) : true,
    }))
    : (lineup ?? []).map((artist) => ({ artistId: artist.artistId, name: artist.name, quota: 0, inLineup: true }));
  const allocation = (type: string) => set?.allocations.find((row) => row.ticketType === type)?.allocation ?? 0;
  return (
    <ShowFrame context={context} tab="booking" title="예매 설정" back={back}>
      <BookingForm
        showId={context.show.showId}
        published={context.published}
        initial={{
          mode: context.show.ticketingMode,
          bookingOpensAt: toLocalInput(set?.bookingOpensAt),
          capacity: set ? String(set.capacity) : "",
          GENERAL: String(allocation("GENERAL")),
          PERFORMER_INVITE: String(allocation("PERFORMER_INVITE")),
          GUEST_INVITE: String(allocation("GUEST_INVITE")),
          WALK_IN: String(allocation("WALK_IN")),
        }}
        quotas={quotas}
      />
    </ShowFrame>
  );
}
