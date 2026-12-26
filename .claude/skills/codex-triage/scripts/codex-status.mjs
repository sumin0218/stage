#!/usr/bin/env node
// Shows the Codex review state and the unresolved Codex threads of pull requests.
//   node .claude/skills/codex-triage/scripts/codex-status.mjs          every pull request
//   node .claude/skills/codex-triage/scripts/codex-status.mjs 62 9     only these
//   add --all to list resolved Codex threads too
// Needs an authenticated gh CLI. Reads only; it posts nothing.
import { execFileSync } from 'node:child_process';

const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const { owner, name } = JSON.parse(gh(['repo', 'view', '--json', 'owner,name']));
const isCodex = (login) => /codex/i.test(login ?? '');

const args = process.argv.slice(2);
const showResolved = args.includes('--all');
const requested = args.map(Number).filter(Number.isInteger);
const numbers = requested.length
  ? requested
  : JSON.parse(gh(['pr', 'list', '--state', 'all', '--limit', '1000', '--json', 'number'])).map((pr) => pr.number);

const graphql = (query, number, cursor) => {
  const args = ['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner.login}`, '-f', `name=${name}`, '-F', `number=${number}`];
  if (cursor) args.push('-f', `cursor=${cursor}`);
  return JSON.parse(gh(args)).data.repository.pullRequest;
};

const details = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { number title state headRefOid mergeStateStatus } }
}`;

// Every node of a pull request connection, page by page. Stopping at the first page would hide
// a thread or the summary comment on a long pull request and report it as clean.
function all(connection, fields, number) {
  const query = `query($owner: String!, $name: String!, $number: Int!, $cursor: String) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) {
      ${connection}(first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { ${fields} } }
    } }
  }`;
  const nodes = [];
  let cursor;
  do {
    const page = graphql(query, number, cursor)[connection];
    nodes.push(...page.nodes);
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : undefined;
  } while (cursor);
  return nodes;
}

// The summary comment carries the state as JSON in an HTML comment:
// <!-- codex-review-state:v1 {"code_review":{"commit_sha":"…","status":"completed",…}} -->
function reviewState(comments) {
  const summary = comments.filter((c) => isCodex(c.author?.login) && c.body.includes('codex-review-state:v1')).at(-1);
  const json = summary?.body.match(/codex-review-state:v1 (\{.*?\}) -->/)?.[1];
  if (!json) return undefined;
  try {
    return JSON.parse(json).code_review;
  } catch {
    return undefined;
  }
}

// "**<sub><sub>![P2 Badge](…)</sub></sub>  Title**" → { priority: 'P2', title: 'Title' }
function finding(body) {
  const priority = body.match(/!\[(P\d) Badge\]/)?.[1] ?? '?';
  const title = body.match(/<\/sub><\/sub>\s*([^*]+?)\s*\*\*/)?.[1] ?? body.split('\n')[0].slice(0, 100);
  return { priority, title };
}

for (const number of numbers) {
  const pr = graphql(details, number);
  const comments = all('comments', 'author { login } body', number);
  const reviewThreads = all(
    'reviewThreads',
    'id isResolved path line originalLine comments(first: 1) { nodes { author { login } body url } }',
    number,
  );
  const state = reviewState(comments);
  const limited = comments.some((c) => isCodex(c.author?.login) && /usage limits/i.test(c.body));
  const threads = reviewThreads.filter((t) => isCodex(t.comments.nodes[0]?.author?.login));
  const open = threads.filter((t) => !t.isResolved);

  const reviewed = state?.commit_sha?.slice(0, 7) ?? '-';
  const head = pr.headRefOid.slice(0, 7);
  let review = state?.status ?? 'none';
  if (review === 'failed' && limited) review = 'failed (usage limits)';
  console.log(`#${pr.number} ${pr.state} ${pr.mergeStateStatus} review=${review} reviewed=${reviewed} head=${head} unresolved=${open.length}  ${pr.title}`);

  if (state?.status === 'failed') console.log('  → 다시 요청: gh pr comment ' + pr.number + ' --body "@codex review"');
  if (pr.state === 'OPEN' && state?.commit_sha && state.commit_sha !== pr.headRefOid) {
    console.log('  → 마지막 리뷰 뒤에 커밋이 더 있다. 큰 변경이면 @codex review로 다시 요청한다.');
  }
  for (const thread of showResolved ? threads : open) {
    const first = thread.comments.nodes[0];
    const { priority, title } = finding(first.body);
    const mark = thread.isResolved ? 'resolved ' : '';
    console.log(`  - ${mark}[${priority}] ${thread.path}:${thread.line ?? thread.originalLine ?? '?'} ${title}`);
    console.log(`    thread=${thread.id} ${first.url}`);
  }
}
