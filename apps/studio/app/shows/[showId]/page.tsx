import Link from "next/link";
import type { Inventory, ShowArtist, ShowParticipant } from "../../../lib/api";
import { frameSpan, frameTime } from "../../../lib/datetime";
import { Icon } from "../../ui/icons";
import { allocationOf, readInventory, readLineup, readParticipants, staffCounts } from "./data";
import { ShowFrame, ShowRefused } from "./frame";
import { loadShow, programUrl, type ShowContext } from "./load";
import { CopyLink, ReadyActions, Rows, type RowItem } from "./parts";
import { counted, readiness } from "./readiness";

export const metadata = { title: "공연 관리 | STAGE Studio" };
export const dynamic = "force-dynamic";

// The 개요 tab (D53): 공연 준비 while the show is a draft (S115, S207), 공연 개요 once it is published
// (S119). The result screen after the show (S155) is not built yet, so an ended show keeps 공연 개요
// without the buttons that change it.
export default async function OverviewPage({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const load = await loadShow(showId);
  if (!load.ok) return <ShowRefused forbidden={load.forbidden} me={load.me} />;
  const context = load.context;
  const [lineup, participants, inventory] = await Promise.all([
    readLineup(context),
    readParticipants(context),
    readInventory(context),
  ]);

  if (!context.published) {
    const items = readiness(context.show, inventory, context.href, context.officer);
    const known = counted(items);
    const done = known.filter((item) => item.done).length;
    const ready = done === known.length;
    return (
      <ShowFrame context={context} tab="overview" ready={ready}>
        <div className="s-body s-two">
          <Ready context={context} items={items} done={done} total={known.length} ready={ready} />
          <aside className="s-side" aria-label="참여자와 공개 뒤 메뉴">
            <PeopleRows context={context} lineup={lineup} participants={participants} />
            <p className="s-hint">참여자는 공개 조건이 아닙니다. 공개한 뒤에도 바꿀 수 있습니다.</p>
            <h3>공개하면 열리는 메뉴</h3>
            <ul className="s-opens">
              <li>공연 링크 복사와 관객용 팸플릿</li>
              <li>초대 링크와 예매 명단</li>
              <li>공연 당일 QR 검표, 현장 발급, 수동 입장</li>
            </ul>
          </aside>
        </div>
      </ShowFrame>
    );
  }

  const url = programUrl(context);
  const lead = participants?.find((participant) => participant.roles.includes("LEAD"));
  const editable = context.canEdit && !context.ended;
  const page = `${context.href}/show-page`;
  return (
    <ShowFrame context={context} tab="overview">
      <div className="s-body s-two">
        <section className="s-main" aria-label="공연 개요">
          {url && (
            <div className="s-linkbar">
              <span className="s-link-l"><small>공연 링크</small><b>{url.replace(/^https?:\/\//, "")}</b></span>
              <span className="s-link-b">
                <CopyLink url={url} />
                <a href={url} className="s-btn-gray">팸플릿 보기</a>
              </span>
            </div>
          )}
          {context.free && context.officer && <Pulse context={context} inventory={inventory} />}
        </section>
        <aside className="s-side" aria-labelledby="facts">
          <h3 id="facts">공연 정보</h3>
          <dl className="s-facts">
            <Fact label="일정" value={context.show.startsAt ? frameSpan(context.show.startsAt, context.show.endsAt) : "정하지 않았습니다"}
              href={editable ? `${page}#when` : undefined} />
            <Fact label="장소" value={context.show.venueName ?? "정하지 않았습니다"} href={editable ? `${page}#when` : undefined} />
            <Fact label="예매" value={bookingFact(context, inventory)}
              href={editable && context.officer ? `${context.href}/booking/settings` : undefined} />
            {lead && <Fact label="공연 대표" value={lead.name} href={editable ? `${context.href}/participants#staff` : undefined} />}
          </dl>
        </aside>
      </div>
    </ShowFrame>
  );
}

function Ready({ context, items, done, total, ready }: {
  context: ShowContext;
  items: ReturnType<typeof readiness>;
  done: number;
  total: number;
  ready: boolean;
}) {
  const left = total - done;
  const firstMissing = items.find((item) => !item.done && item.href);
  return (
    <section className="s-main" aria-labelledby="ready-title">
      <div className="s-ready-head">
        <h2 id="ready-title">{ready ? "공개할 준비가 됐습니다" : `공개까지 ${left}개 남았습니다`}</h2>
        <span className="s-frac" role="img" aria-label={`${total}개 중 ${done}개 완료`}><b>{done}</b>/{total}</span>
      </div>
      <div className="s-seg" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => <i key={index} data-on={index < done ? "" : undefined} />)}
      </div>
      <ul className="s-checks">
        {items.map((item) => (
          <li key={item.key} data-ok={item.done ? "" : undefined} data-next={item === firstMissing && context.canEdit ? "" : undefined}>
            <span className="s-tick">{item.done && <Icon name="tick" size={14} stroke={1.9} />}</span>
            <span className="s-cl">
              <b>{item.label}<span className="sr-only">{item.done ? ", 완료" : ", 입력 필요"}</span></b>
              <small>{item.detail}</small>
            </span>
            {context.canEdit && item.href && (
              <Link href={item.href} className={item === firstMissing ? "s-next" : "s-edit"} aria-label={`${item.label} ${item.done ? "수정" : "입력하기"}`}>
                {item.done ? "수정" : "입력하기"}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <ReadyActions
        showId={context.show.showId}
        previewHref={`${context.href}/preview`}
        canPublish={context.canEdit}
        ready={ready}
        hint={!context.canEdit
          ? "공연 정보 수정과 공개는 공연 대표와 임원진이 합니다."
          : ready
            ? "공개하면 공연 링크가 생기고 예매·입장 메뉴가 모두 열립니다."
            : "빠진 항목을 채우면 공개하기 버튼이 켜집니다."}
      />
    </section>
  );
}

function PeopleRows({ context, lineup, participants }: {
  context: ShowContext;
  lineup: ShowArtist[] | undefined;
  participants: ShowParticipant[] | undefined;
}) {
  const rows: RowItem[] = [];
  const people = `${context.href}/participants`;
  if (lineup) {
    rows.push({
      label: "라인업",
      detail: lineup.length ? lineup.map((artist) => artist.name).join(", ") : "아직 넣은 아티스트가 없습니다",
      value: `${lineup.length}명`,
      href: context.officer ? `${people}#lineup` : undefined,
      locked: context.officer ? undefined : "라인업은 임원진이 정합니다.",
    });
  }
  if (participants) {
    const staff = staffCounts(participants);
    rows.push({ label: "스태프", detail: `임원진 ${staff.officers}명은 자동으로 스태프입니다`, value: `${staff.total}명`, href: `${people}#staff` });
  }
  if (!rows.length) return <h3>참여자</h3>;
  return (
    <>
      <h3>참여자</h3>
      <Rows rows={rows} />
    </>
  );
}

function Fact({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="s-fact">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {href ? <Link href={href} className="s-edit" aria-label={`${label} 바꾸기`}>바꾸기</Link> : <span />}
    </div>
  );
}

function bookingFact(context: ShowContext, inventory: Inventory | "none" | undefined): string {
  if (!context.free) return "티켓 없는 공연";
  if (inventory && inventory !== "none") return `무료 자유석 · 정원 ${inventory.capacity}명`;
  return "무료 자유석";
}

// The booking lamp of a published show: 오픈 전 until the opening time, then 진행 중 until the online
// seats run out.
function bookingLamp(ended: boolean, opens: string | null, remaining: number, now = Date.now()) {
  if (ended) return { s: "end", text: "마감" };
  if (!opens) return { s: "soon", text: "예매 오픈 시각을 정하지 않았습니다" };
  if (Date.parse(opens) > now) return { s: "soon", text: `오픈 전 · ${frameTime(opens)} 오픈` };
  if (remaining === 0) return { s: "end", text: "매진" };
  return { s: "on", text: `진행 중 · ${frameTime(opens)} 오픈` };
}

// 예매 at a glance: tickets given against the capacity, by kind (S119). The lists behind it (S135, S131)
// are not built yet, so their rows are locked.
function Pulse({ context, inventory }: { context: ShowContext; inventory: Inventory | "none" | undefined }) {
  const settings = `${context.href}/booking/settings`;
  if (!inventory || inventory === "none") {
    return (
      <section className="s-pulse" aria-labelledby="pulse-title">
        <div className="s-pulse-head"><h2 id="pulse-title">예매</h2></div>
        <p className="s-hint">{inventory === "none" ? "정원과 예매 오픈 시각을 아직 정하지 않았습니다." : "지금은 예매 현황을 불러올 수 없습니다."}</p>
        {inventory === "none" && <Rows rows={[{ label: "예매 설정", detail: "정원과 배정, 예매 오픈 시각", href: settings }]} />}
      </section>
    );
  }
  const general = allocationOf(inventory, "GENERAL");
  const performer = allocationOf(inventory, "PERFORMER_INVITE");
  const guest = allocationOf(inventory, "GUEST_INVITE");
  const walkIn = allocationOf(inventory, "WALK_IN");
  const sold = general?.validCount ?? 0;
  const invited = (performer?.validCount ?? 0) + (guest?.validCount ?? 0);
  const invites = (performer?.allocation ?? 0) + (guest?.allocation ?? 0);
  const walk = walkIn?.allocation ?? 0;
  const issued = inventory.allocations.reduce((sum, row) => sum + row.validCount, 0);
  const left = Math.max(0, inventory.capacity - sold - invited - walk);
  const lamp = bookingLamp(context.ended, inventory.bookingOpensAt, general?.remaining ?? 0);
  const held = (performer?.held ?? 0) + (guest?.held ?? 0);
  return (
    <section className="s-pulse" aria-labelledby="pulse-title">
      <div className="s-pulse-head">
        <h2 id="pulse-title">예매</h2>
        <span className="s-lamp" data-s={lamp.s}>{lamp.s !== "end" && <i aria-hidden="true" />}{lamp.text}</span>
      </div>
      <p className="s-big"><b>{issued}</b><span>/ {inventory.capacity}명 발급</span></p>
      <div className="s-meter" role="img" aria-label={`일반 ${sold}명, 초대 ${invited}명 발급, 온라인 남은 자리 ${left}석, 현장 입장 ${walk}석`}>
        <i className="a" style={{ flex: sold }} />
        <i className="b" style={{ flex: invited }} />
        <i className="c" style={{ flex: left }} />
        <i className="d" style={{ flex: walk }} />
      </div>
      <ul className="s-legend">
        <li><i className="a" />일반 {sold} / {general?.allocation ?? 0}</li>
        <li><i className="b" />초대 {invited} / {invites}</li>
        <li><i className="c" />남은 자리 {left}</li>
        <li><i className="d" />현장 {walk}석은 공연 당일</li>
      </ul>
      <Rows rows={[
        { label: "예매 명단", detail: "이름, 연락처, 입장 상태를 표로 봅니다", value: `${issued}명`, locked: "예매 명단은 준비 중입니다." },
        { label: "초대 링크", detail: "아직 쓰지 않은 링크", value: `${held}개`, locked: "초대 링크는 준비 중입니다." },
      ]} />
    </section>
  );
}
