import { toLocalInput } from "../../../../lib/datetime";
import { ShowFrame, ShowRefused } from "../frame";
import { loadShow, programUrl } from "../load";
import { ShowPageForm } from "./form";

export const metadata = { title: "공연 페이지 | STAGE Studio" };
export const dynamic = "force-dynamic";

// The 공연 페이지 tab (S125): what audiences see in the pamphlet, saved at once (UC-04, UC-07). The lead
// and the officers change it; others of the show see it read-only. The API checks the role again.
export default async function ShowPageTab({ params }: { params: Promise<{ showId: string }> }) {
  const { showId } = await params;
  const load = await loadShow(showId);
  if (!load.ok) return <ShowRefused forbidden={load.forbidden} me={load.me} />;
  const { show, club, canEdit, ended, published, href } = load.context;
  // The address part before the slug, as in the link of a published show: host/clubs/{club}/shows/.
  const live = programUrl({ ...load.context, published: true });
  const slugPrefix = live && club ? live.replace(/^https?:\/\//, "").slice(0, -show.slug.length) : "…/shows/";
  return (
    <ShowFrame context={load.context} tab="page">
      <ShowPageForm
        showId={show.showId}
        previewHref={`${href}/preview`}
        slug={show.slug}
        slugPrefix={slugPrefix}
        posterUrl={show.posterUrl}
        photos={show.photos}
        published={published}
        readOnly={!canEdit || ended}
        readOnlyNote={ended ? "종료된 공연은 고칠 수 없습니다." : "공연 페이지는 공연 대표와 임원진이 고칩니다."}
        saved={{ startsAt: show.startsAt, endsAt: show.endsAt }}
        initial={{
          name: show.name,
          startsAt: toLocalInput(show.startsAt),
          endsAt: toLocalInput(show.endsAt),
          venueName: show.venueName ?? "",
          venueLocation: show.venueLocation ?? "",
          description: show.description ?? "",
          venueGuide: show.venueGuide ?? "",
          notice: show.notice ?? "",
        }}
      />
    </ShowFrame>
  );
}
