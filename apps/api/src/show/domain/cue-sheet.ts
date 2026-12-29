// UC-06: what a cue sheet save changes and why it is refused (R11, R13, D9, D10), and the cue sheet as the
// studio reads it. No Nest, Drizzle or pg here.
import { plannedStarts, type SegmentStatusName } from './show-page.js';

// The fields of a segment that only staff and officers see (docs/domain/glossary.md, 운영 전용 정보).
// Staff change these and nothing else (UC-06).
export interface OperatorFields {
  micCount: number | null;
  soundFileName: string | null;
  lightingRequest: string | null;
  changeoverNote: string | null;
  staffNote: string | null;
  rehearsalPosition: number | null;
  performerReady: boolean;
}

// What an officer decides about a segment, besides its place and its cast.
export interface PlanFields {
  title: string;
  // Seconds (docs/architecture/erd.md, 표기 규칙).
  expectedDuration: number;
  changeoverDuration: number;
}

export type SegmentValues = PlanFields & OperatorFields;

export interface StoredSegment extends SegmentValues {
  segmentId: string;
  position: number;
  status: SegmentStatusName;
  startedAt: Date | null;
  endedAt: Date | null;
}

export interface Appearance {
  segmentId: string;
  artistId: string;
}

// One segment of a save request, in the order of the request. No segmentId is a new segment.
export interface SegmentInput extends SegmentValues {
  segmentId?: string;
  artistIds: readonly string[];
}

// An officer of the show's club decides the segments, their order and their cast (D9). Staff of the
// show, who are not officers, change the stage plan only (D10).
export type CueSheetEditor = 'OFFICER' | 'STAFF';

export type SaveRefusal =
  | { code: 'REFERENCE_NOT_FOUND'; field: 'segmentId' }
  | { code: 'FORBIDDEN' }
  | { code: 'SEGMENT_ORDER_LOCKED' };

export interface SegmentChange {
  segmentId: string;
  position: number;
  values: SegmentValues;
}

export interface NewSegment {
  position: number;
  values: SegmentValues;
  artistIds: string[];
}

export interface SavePlan {
  deleted: string[];
  // Kept segments whose place or values change.
  changed: SegmentChange[];
  added: NewSegment[];
  castAdded: Appearance[];
  castRemoved: Appearance[];
  // Every artist the saved cue sheet casts, to check against the club (R17).
  artistIds: string[];
}

const planFields = ['title', 'expectedDuration', 'changeoverDuration'] as const;
const operatorFields = [
  'micCount',
  'soundFileName',
  'lightingRequest',
  'changeoverNote',
  'staffNote',
  'rehearsalPosition',
  'performerReady',
] as const;

const valuesOf = (segment: SegmentValues): SegmentValues => ({
  title: segment.title,
  expectedDuration: segment.expectedDuration,
  changeoverDuration: segment.changeoverDuration,
  micCount: segment.micCount,
  soundFileName: segment.soundFileName,
  lightingRequest: segment.lightingRequest,
  changeoverNote: segment.changeoverNote,
  staffNote: segment.staffNote,
  rehearsalPosition: segment.rehearsalPosition,
  performerReady: segment.performerReady,
});

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

// Plans a save of the whole cue sheet against its stored state, read under the cue sheet root lock
// after the version matched (docs/architecture/api.md, 큐시트 버전). The order of the request is the
// order of positions 1..n (R11); stored segments the request leaves out are deleted.
// Checks run in this order: every segmentId is a segment of this show, staff change only the stage
// plan, and nothing that has started or been skipped moves (R13, D11).
export function planSave(
  stored: readonly StoredSegment[],
  cast: readonly Appearance[],
  request: readonly SegmentInput[],
  editor: CueSheetEditor,
): SaveRefusal | SavePlan {
  const ordered = [...stored].sort((a, b) => a.position - b.position);
  const byId = new Map(ordered.map((segment) => [segment.segmentId, segment]));
  if (request.some((segment) => segment.segmentId !== undefined && !byId.has(segment.segmentId))) {
    return { code: 'REFERENCE_NOT_FOUND', field: 'segmentId' };
  }
  const castOf = new Map<string, Set<string>>(ordered.map((segment) => [segment.segmentId, new Set<string>()]));
  for (const { segmentId, artistId } of cast) castOf.get(segmentId)?.add(artistId);

  if (editor === 'STAFF' && !onlyStagePlan(ordered, castOf, request)) return { code: 'FORBIDDEN' };
  if (!keepsStartedOrder(ordered, request)) return { code: 'SEGMENT_ORDER_LOCKED' };

  const kept = new Set(request.flatMap((segment) => (segment.segmentId ? [segment.segmentId] : [])));
  const plan: SavePlan = {
    deleted: ordered.filter((segment) => !kept.has(segment.segmentId)).map((segment) => segment.segmentId),
    changed: [],
    added: [],
    castAdded: [],
    castRemoved: [],
    artistIds: [...new Set(request.flatMap((segment) => segment.artistIds))],
  };
  request.forEach((segment, index) => {
    const position = index + 1;
    const values = valuesOf(segment);
    if (segment.segmentId === undefined) {
      plan.added.push({ position, values, artistIds: [...new Set(segment.artistIds)] });
      return;
    }
    const before = byId.get(segment.segmentId)!;
    const moved = before.position !== position;
    if (moved || [...planFields, ...operatorFields].some((field) => before[field] !== values[field])) {
      plan.changed.push({ segmentId: segment.segmentId, position, values });
    }
    const was = castOf.get(segment.segmentId)!;
    const now = new Set(segment.artistIds);
    for (const artistId of now) if (!was.has(artistId)) plan.castAdded.push({ segmentId: segment.segmentId, artistId });
    for (const artistId of was) if (!now.has(artistId)) plan.castRemoved.push({ segmentId: segment.segmentId, artistId });
  });
  return plan;
}

// Staff send back the same segments in the same order, with the same title, cast, expected length and
// changeover (UC-06; docs/architecture/api.md, 큐시트 버전).
function onlyStagePlan(
  ordered: readonly StoredSegment[],
  castOf: ReadonlyMap<string, ReadonlySet<string>>,
  request: readonly SegmentInput[],
): boolean {
  if (request.length !== ordered.length) return false;
  return request.every((segment, index) => {
    const before = ordered[index];
    if (segment.segmentId !== before.segmentId) return false;
    if (planFields.some((field) => segment[field] !== before[field])) return false;
    return sameSet(new Set(segment.artistIds), castOf.get(before.segmentId)!);
  });
}

// R13 and D11. Once a segment has started or been skipped, the order is fixed: the started and skipped
// segments stay first, in their order, and the segments that have not started keep their order among
// themselves. New segments go after the started ones, and segments that have not started may be
// deleted. Before anything starts, any order is allowed.
function keepsStartedOrder(ordered: readonly StoredSegment[], request: readonly SegmentInput[]): boolean {
  const started = ordered.filter((segment) => segment.status !== 'SCHEDULED');
  if (started.length === 0) return true;
  // Walked over the started segments, so a request shorter than them, which would delete the rest, fails.
  if (started.some((segment, index) => request[index]?.segmentId !== segment.segmentId)) return false;
  const sent = request.flatMap((segment) => (segment.segmentId ? [segment.segmentId] : []));
  const sentSet = new Set(sent);
  const storedOrder = ordered.filter((segment) => sentSet.has(segment.segmentId)).map((segment) => segment.segmentId);
  return sent.every((segmentId, index) => segmentId === storedOrder[index]);
}

export interface CueSheetRoot {
  version: number;
  updatedAt: Date;
}

export interface ArtistName {
  artistId: string;
  name: string;
}

const byName = new Intl.Collator('ko');
const iso = (value: Date | null) => value?.toISOString() ?? null;

// StudioCueSheet, field by field, in position order. The artists of a segment come by name, and the
// planned start is computed from the show start, never stored (docs/domain/aggregates.md, 예정 시각).
export function studioCueSheet(
  show: { showId: string; startsAt: Date | null },
  root: CueSheetRoot,
  stored: readonly StoredSegment[],
  cast: readonly Appearance[],
  names: readonly ArtistName[],
) {
  const ordered = [...stored].sort((a, b) => a.position - b.position);
  const planned = plannedStarts(show.startsAt, ordered);
  const nameOf = new Map(names.map((artist) => [artist.artistId, artist.name]));
  return {
    showId: show.showId,
    cueSheetVersion: root.version,
    updatedAt: root.updatedAt.toISOString(),
    segments: ordered.map((segment) => ({
      segmentId: segment.segmentId,
      position: segment.position,
      title: segment.title,
      artists: cast
        .filter((appearance) => appearance.segmentId === segment.segmentId && nameOf.has(appearance.artistId))
        .map(({ artistId }) => ({ artistId, name: nameOf.get(artistId)! }))
        .sort((a, b) => byName.compare(a.name, b.name) || a.artistId.localeCompare(b.artistId)),
      expectedDuration: segment.expectedDuration,
      changeoverDuration: segment.changeoverDuration,
      status: segment.status,
      plannedStartAt: iso(planned.get(segment.segmentId) ?? null),
      startedAt: iso(segment.startedAt),
      endedAt: iso(segment.endedAt),
      micCount: segment.micCount,
      soundFileName: segment.soundFileName,
      lightingRequest: segment.lightingRequest,
      changeoverNote: segment.changeoverNote,
      staffNote: segment.staffNote,
      rehearsalPosition: segment.rehearsalPosition,
      performerReady: segment.performerReady,
    })),
  };
}

export type StudioCueSheet = ReturnType<typeof studioCueSheet>;
