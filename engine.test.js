process.env.NODE_ENV = 'test';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSse, extractJson } from './mcp.js';
import { buildContext, flattenHits, traceEntry, AGENTS } from './server.js';

test('parseSse reads an SSE data frame', () => {
  const body = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"ok":true}}\n\n';
  assert.deepEqual(parseSse(body), { jsonrpc: '2.0', id: 1, result: { ok: true } });
});

test('parseSse reads a plain JSON body', () => {
  assert.deepEqual(parseSse('{"a":1}'), { a: 1 });
});

test('parseSse takes the last frame when several arrive', () => {
  const body = 'data: {"n":1}\n\ndata: {"n":2}\n\n';
  assert.equal(parseSse(body).n, 2);
});

test('parseSse refuses an empty body', () => {
  assert.throws(() => parseSse(''), /empty MCP response/);
});

test('extractJson reads a bare object', () => {
  assert.deepEqual(extractJson('{"answer":"hi","remember":null}'), { answer: 'hi', remember: null });
});

test('extractJson reads a fenced object', () => {
  const reply = 'Sure:\n```json\n{"answer":"priced at 450","remember":{"text":"identity is 450"}}\n```';
  assert.equal(extractJson(reply).remember.text, 'identity is 450');
});

test('extractJson ignores prose around the object', () => {
  assert.equal(extractJson('Here you go {"answer":"ok"} thanks').answer, 'ok');
});

test('extractJson returns null when there is no object', () => {
  assert.equal(extractJson('no json here'), null);
});

test('buildContext numbers the retrieved memories', () => {
  const text = buildContext([{ text: 'identity is 450-600' }, { text: 'menus print on 300gsm' }]);
  assert.match(text, /^\[1\] identity is 450-600/);
  assert.match(text, /\[2\] menus print on 300gsm/);
});

test('flattenHits reads the real context_search shape', () => {
  const search = {
    results: {
      knowledge_base: [{ content: 'rate card doc', score: 0.4 }],
      memory: [{ memory: 'identity is 450-600', score: 0.55, created_at: '2026-12-23T08:51:12.880Z' }],
      conversation: { hits: [{ content: 'earlier turn', score: 0.3 }] },
    },
  };
  const hits = flattenHits(search);
  assert.equal(hits.length, 3);
  assert.equal(hits[0].text, 'identity is 450-600');
  assert.match(buildContext(hits), /identity is 450-600/);
});

test('buildContext says so when nothing matched', () => {
  assert.match(buildContext([]), /No stored decisions/);
});

test('traceEntry stamps a time and keeps the extra fields', () => {
  const entry = traceEntry('context_search', 'identity price', { hits: 2 });
  assert.equal(entry.step, 'context_search');
  assert.equal(entry.hits, 2);
  assert.ok(!Number.isNaN(Date.parse(entry.at)));
});

test('both agents exist and demand JSON', () => {
  assert.deepEqual(Object.keys(AGENTS).sort(), ['print', 'quote']);
  assert.match(AGENTS.quote.system, /one JSON object/);
  assert.match(AGENTS.print.system, /Arabic typesetting/);
});
