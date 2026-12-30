export type ArtistQuery = { q?: string; filter?: string; page?: string; show?: string };
export type RouteQuery = Record<string, string | string[] | undefined>;

export function readArtistQuery(query: RouteQuery): ArtistQuery {
  const scalar = (key: string) => typeof query[key] === "string" ? query[key] : undefined;
  const filter = scalar("filter");
  const page = scalar("page");
  const show = scalar("show");
  return {
    q: scalar("q")?.slice(0, 100),
    filter: filter === "guest" || filter === "linked" ? filter : undefined,
    page: page && /^\d{1,8}$/.test(page) ? page : undefined,
    show: show && /^[a-f0-9-]{36}$/i.test(show) ? show : undefined,
  };
}

export function artistHref(path: string, query: ArtistQuery = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value && !(key === "page" && value === "1")) params.set(key, value);
  }
  return params.size ? `${path}?${params}` : path;
}
