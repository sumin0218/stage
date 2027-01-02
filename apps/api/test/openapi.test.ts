import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

type Schema = {
  $ref?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  enum?: string[];
};
type Response = { $ref?: string; description?: string; content?: Record<string, { schema?: Schema }> };
type Operation = {
  operationId: string;
  security?: Record<string, string[]>[];
  'x-stage-roles'?: string[];
  'x-stage-status'?: string;
  deprecated?: boolean;
  responses: Record<string, Response>;
};
const methods = ['get', 'put', 'post', 'patch', 'delete'] as const;
type Method = (typeof methods)[number];
type Spec = {
  paths: Record<string, Partial<Record<Method, Operation>>>;
  components: { schemas: Record<string, Schema>; responses: Record<string, Response> };
};

const readDoc = (name: string) => readFileSync(new URL(`../../../docs/architecture/${name}`, import.meta.url), 'utf8');
const spec = parse(readDoc('openapi.yaml')) as Spec;
const guide = readDoc('api.md');

const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  methods.flatMap((method) => {
    const op = item[method];
    return op ? [{ path, method, op, key: `${method.toUpperCase()} ${path}` }] : [];
  }),
);
const publicOperations = operations.filter(({ path }) => path.startsWith('/public/'));
const studioOperations = operations.filter(({ path }) => path.startsWith('/studio/'));
const adminOperations = operations.filter(({ path }) => path.startsWith('/admin/'));

// 관객 응답에 나오면 안 되는 필드 이름. 이메일과 계정, 계정 프로필, 재고 수량, 통계, 공개 동의 여부와 저장 키다.
const fieldsHiddenFromAttendees = [
  'email', 'verifiedEmail', 'accountId', 'actor', 'createdBy', 'recordedBy', 'roles',
  'phone', 'birthDate', 'school', 'department', 'admissionYear', 'needsProfileSetup',
  'capacity', 'allocation', 'allocations', 'validCount', 'held', 'remaining', 'quota', 'inviteQuotas',
  'issuedCount', 'canceledCount', 'checkedInCount', 'noShowRate', 'visitCount', 'bookingCount',
  'profilePublicConsent', 'instagramPublicConsent', 'photoKey', 'posterKey', 'checkedInAt', 'gateName',
];
const roles = new Set(['ACCOUNT', 'CLUB_MEMBER', 'PRESIDENT', 'OFFICER', 'SHOW_PARTICIPANT', 'LEAD', 'STAFF', 'ARTIST']);
// Sign-up runs before a session exists, so its phone verification and the affiliation picker's lists
// need none either (docs/adr/0018-phone-verification.md).
const accountBootstrap = new Set([
  'requestAccountVerification',
  'confirmAccountVerification',
  'requestPhoneVerification',
  'confirmPhoneVerification',
  'createAccount',
  'login',
  'listCampuses',
  'listDepartments',
]);

function refName(ref: string, kind: 'schemas' | 'responses'): string {
  const prefix = `#/components/${kind}/`;
  assert.ok(ref.startsWith(prefix), ref);
  return ref.slice(prefix.length);
}

function resolveResponse(response: Response): Response {
  if (!response.$ref) return response;
  const resolved = spec.components.responses[refName(response.$ref, 'responses')];
  assert.ok(resolved, response.$ref);
  return resolved;
}

function walk(schema: Schema | undefined, fields: Set<string>, schemas: Set<string>): void {
  if (!schema) return;
  if (schema.$ref) {
    const name = refName(schema.$ref, 'schemas');
    if (schemas.has(name)) return;
    schemas.add(name);
    walk(spec.components.schemas[name], fields, schemas);
    return;
  }
  for (const [field, value] of Object.entries(schema.properties ?? {})) {
    fields.add(field);
    walk(value, fields, schemas);
  }
  walk(schema.items, fields, schemas);
  for (const part of [...(schema.allOf ?? []), ...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) {
    walk(part, fields, schemas);
  }
}

function responseShape(op: Operation) {
  const fields = new Set<string>();
  const schemas = new Set<string>();
  for (const response of Object.values(op.responses)) {
    for (const media of Object.values(resolveResponse(response).content ?? {})) walk(media.schema, fields, schemas);
  }
  return { fields, schemas };
}

function access(op: Operation): string {
  if (op['x-stage-roles']) return [...op['x-stage-roles']].sort().join(',');
  if (op.security?.some((requirement) => 'attendeeVerification' in requirement)) return 'attendee';
  return 'none';
}

function errorCodeTable(): Map<string, number> {
  const start = guide.indexOf('### 오류 코드');
  const end = guide.indexOf('## 요청 키');
  assert.ok(start > 0 && end > start, 'api.md has the error code section');
  const rows = guide.slice(start, end).matchAll(/^\| `([A-Z_]+)` \| (\d{3}) \|/gm);
  return new Map([...rows].map(([, code, status]) => [code, Number(status)]));
}

test('attendee responses leave out operations-only fields, contacts and inventory', () => {
  for (const { key, op } of publicOperations) {
    const { fields } = responseShape(op);
    const leaked = fieldsHiddenFromAttendees.filter((field) => fields.has(field));
    assert.deepEqual(leaked, [], key);
  }
});

test('attendee responses never reference studio schemas', () => {
  for (const { key, op } of publicOperations) {
    const studioSchemas = [...responseShape(op).schemas].filter((name) => name.startsWith('Studio'));
    assert.deepEqual(studioSchemas, [], key);
  }
});

test('the staff preview returns the attendee show page schema', () => {
  const preview = spec.paths['/studio/shows/{showId}/preview']?.get;
  assert.equal(preview?.responses['200']?.content?.['application/json']?.schema?.$ref, '#/components/schemas/ShowPage');
});

test('attendee operations never take a staff session', () => {
  for (const { key, op } of publicOperations) {
    assert.ok(op.security, `${key} declares security`);
    assert.ok(
      op.security.length === 0 || (op.security.length === 1 && 'attendeeVerification' in op.security[0]!),
      key,
    );
    assert.equal(op['x-stage-roles'], undefined, key);
  }
});

test('studio operations require a session and declare roles', () => {
  for (const { key, op } of studioOperations) {
    if (accountBootstrap.has(op.operationId)) {
      assert.deepEqual(op.security, [], key);
      assert.equal(op['x-stage-roles'], undefined, key);
      continue;
    }
    assert.deepEqual(op.security, [{ staffSession: [] }], key);
    const declared = op['x-stage-roles'] ?? [];
    assert.ok(declared.length > 0, `${key} declares x-stage-roles`);
    for (const role of declared) assert.ok(roles.has(role), `${key}: unknown role ${role}`);
  }
});

// D14: only a STAGE admin opens the admin API, and the studio API never asks for one.
test('admin operations require a session and the STAGE admin role only', () => {
  assert.ok(adminOperations.length > 0);
  for (const { key, op } of adminOperations) {
    assert.deepEqual(op.security, [{ staffSession: [] }], key);
    assert.deepEqual(op['x-stage-roles'], ['STAGE_ADMIN'], key);
  }
  for (const { key, op } of studioOperations) assert.ok(!op['x-stage-roles']?.includes('STAGE_ADMIN'), key);
});

// D10: the door is for the show lead and staff only. An officer is staff (R55), and an artist role does
// not open it.
test('the door takes the lead or staff role and nothing else', () => {
  const dayOf = ['checkInTicket', 'issueWalkIn', 'recordManualEntry'];
  const found = studioOperations.filter(({ op }) => dayOf.includes(op.operationId));
  assert.deepEqual(found.map(({ op }) => op.operationId).sort(), [...dayOf].sort());
  for (const { key, op } of found) assert.deepEqual([...(op['x-stage-roles'] ?? [])].sort(), ['LEAD', 'STAFF'], key);
});

// R3: the lead is changed by the president and never given or taken back as a participant role. The
// artist role comes from the lineup (ADR 0011), so STAFF is the one role given here.
test('participant role paths take STAFF only and the lead has its own route', () => {
  const path = spec.paths['/studio/shows/{showId}/participants/{accountId}/roles/{role}'];
  assert.ok(path?.put && path.delete);
  assert.deepEqual(spec.components.schemas.ParticipantRole?.enum, ['STAFF']);
  assert.deepEqual(spec.paths['/studio/shows/{showId}/lead']?.put?.['x-stage-roles'], ['PRESIDENT']);
});

test('every path belongs to the attendee, studio or admin API', () => {
  const others = operations.filter(({ path }) => !/^\/(public|studio|admin)\//.test(path) && !['/actuator/health', '/readyz'].includes(path));
  assert.deepEqual(others.map(({ key }) => key), []);
});

// Club responses carry neither the school email nor the application note (ADR 0008).
test('club and member responses leave out the school email and the application note', () => {
  for (const { key, path, op } of studioOperations.filter(({ path }) => path.startsWith('/studio/clubs/'))) {
    const { fields } = responseShape(op);
    assert.ok(!fields.has('schoolEmail') && !fields.has('note'), key + ' ' + path);
  }
});

test('operation ids are unique', () => {
  const ids = operations.map(({ op }) => op.operationId);
  assert.equal(new Set(ids).size, ids.length);
});

test('the error code table in api.md matches the spec and every error response', () => {
  const table = errorCodeTable();
  const codes = spec.components.schemas.ErrorCode?.enum ?? [];
  assert.deepEqual([...table.keys()].sort(), [...codes].sort());

  const used = new Set<string>();
  for (const { key, op } of operations) {
    for (const [status, response] of Object.entries(op.responses)) {
      if (Number(status) < 400) continue;
      const description = resolveResponse(response).description ?? '';
      for (const [code] of description.matchAll(/\b[A-Z][A-Z_]{3,}\b/g)) {
        assert.equal(table.get(code), Number(status), `${key} ${status} lists ${code}`);
        used.add(code);
      }
    }
  }
  const unused = codes.filter((code) => !used.has(code) && code !== 'INTERNAL_ERROR' && code !== 'SERVICE_UNAVAILABLE');
  assert.deepEqual(unused, []);
});

// ADR 0010: the spec holds built, retiring and planned operations side by side, so each one says which.
const statusLabels: Record<string, string> = { implemented: '구현됨', retiring: '정리 대상', planned: '계획' };

test('every operation declares x-stage-status, and only retiring ones are deprecated', () => {
  for (const { key, op } of operations) {
    const status = op['x-stage-status'] ?? '';
    assert.ok(status in statusLabels, `${key} x-stage-status`);
    assert.equal(op.deprecated === true, status === 'retiring', `${key} deprecated`);
  }
});

test('the route list in api.md shows the status the spec declares', () => {
  const rows = [...guide.matchAll(/^\| `(GET|POST|PUT|PATCH|DELETE) (\/[^`]+)` \|.* \| ([^|]+) \|\r?$/gm)];
  const documented = new Map(rows.map(([, method, path, cell]) => [`${method} ${path}`, cell!.trim().replace('(구현됨)', '')]));
  for (const { key, op, path } of operations) {
    if (['/actuator/health', '/readyz'].includes(path)) continue;
    assert.equal(documented.get(key), statusLabels[op['x-stage-status'] ?? ''], key);
  }
});

test('the route list in api.md matches the spec paths and roles', () => {
  const rows = guide.matchAll(/^\| `(GET|POST|PUT|PATCH|DELETE) (\/[^`]+)` \| [^|]+ \| ([^|]+) \|/gm);
  const documented = new Map(
    [...rows].map(([, method, path, role]) => {
      const cell = role!.trim();
      const value = cell === '—' ? 'none' : cell.includes('인증 토큰') ? 'attendee'
        : [...cell.matchAll(/`([A-Z_]+)`/g)].map(([, name]) => name).sort().join(',');
      return [`${method} ${path}`, value];
    }),
  );
  const specified = new Map(
    operations.filter(({ path }) => !['/actuator/health', '/readyz'].includes(path)).map(({ key, op }) => [key, access(op)]),
  );
  assert.deepEqual([...documented.keys()].sort(), [...specified.keys()].sort());
  for (const [key, value] of specified) assert.equal(documented.get(key), value, key);
});
