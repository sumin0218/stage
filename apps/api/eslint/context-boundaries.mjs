// Keeps each context behind its facade (docs/architecture/contexts.md, 호출 규칙과 모듈 구조 초안).
// A file in src/<context>/ may import from another context only:
//   <other>/<other>.facade  the service the other context exports, and its types
//   <other>/<other>.module  so a Nest module can import the module that provides that facade
//   <other>/*.schema        table definitions, for foreign keys only
// Inside ticketing, booking/ and ticket/ do not import each other; they share ticketing/domain.
import path from 'node:path';

const contexts = new Set(['auth', 'club', 'show', 'ticketing', 'checkin', 'notification', 'school', 'stats']);
const ticketingParts = new Set(['booking', 'ticket']);
const src = path.resolve(import.meta.dirname, '../src');

function locate(file) {
  const relative = path.relative(src, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return undefined;
  const [context, part] = relative.split(path.sep);
  if (!contexts.has(context)) return undefined;
  return { context, part: context === 'ticketing' && ticketingParts.has(part) ? part : undefined };
}

function isPublicEntry(target, context) {
  if (path.dirname(target) !== path.join(src, context)) return false;
  const name = path.basename(target).replace(/\.(js|ts|mjs)$/, '');
  return name === `${context}.facade` || name === `${context}.module` || name.endsWith('.schema');
}

export const contextBoundaries = {
  meta: {
    type: 'problem',
    docs: { description: 'Import another context only through its facade, module or schema' },
    schema: [],
    messages: {
      crossContext:
        '{{from}} may import from {{to}} only {{to}}.facade, {{to}}.module or *.schema. Call the {{to}} facade instead.',
      ticketingParts: 'ticketing/{{from}} must not import ticketing/{{to}}. Share code through ticketing/domain.',
    },
  },
  create(context) {
    const filename = context.filename;
    const from = locate(filename);
    if (!from) return {};

    function check(node) {
      const source = node.source?.value;
      if (typeof source !== 'string' || !source.startsWith('.')) return;
      const target = path.resolve(path.dirname(filename), source);
      const to = locate(target);
      if (!to) return;
      if (to.context !== from.context) {
        if (!isPublicEntry(target, to.context)) {
          context.report({ node: node.source, messageId: 'crossContext', data: { from: from.context, to: to.context } });
        }
      } else if (from.part && to.part && from.part !== to.part) {
        context.report({ node: node.source, messageId: 'ticketingParts', data: { from: from.part, to: to.part } });
      }
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};
