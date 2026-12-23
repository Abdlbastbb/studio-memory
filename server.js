import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Meko, extractJson } from './mcp.js';

const ROOT = fileURLToPath(new URL('./', import.meta.url));

const config = {
  port: Number(process.env.PORT ?? 4318),
  mekoUrl: process.env.MEKO_MCP_URL ?? 'https://mcp.mekodata.ai/mcp',
  mekoKey: process.env.MEKO_API_KEY ?? '',
  datapack: process.env.MEKO_DATAPACK_ID ?? '',
  modelBase: process.env.MODEL_BASE ?? 'https://openrouter.ai/api/v1',
  modelKey: process.env.MODEL_KEY ?? '',
  model: process.env.MODEL_NAME ?? '',
};

export const AGENTS = {
  quote: {
    label: 'Quote agent',
    system: `You are the quoting agent of a one-person design studio in Taroudant, Morocco.
Answer in English unless the visitor writes in Arabic, then answer in Arabic.
You price from the studio's own rate card and the decisions stored in memory: reuse a past decision instead of inventing a new price.
Return one JSON object and nothing else:
{"answer": "<the reply to the visitor>", "remember": {"text": "<one durable decision worth remembering>", "kind": "decision"} | null}
Put something in "remember" only when the visitor states a preference, a price agreement or a client rule that a later session should honour.`,
  },
  print: {
    label: 'Print-spec agent',
    system: `You are the print and production agent of a one-person design studio in Taroudant, Morocco.
Answer in English unless the visitor writes in Arabic, then answer in Arabic.
You answer about paper, bleed, ink, folds, file formats and Arabic typesetting, and you honour decisions already stored in memory.
Return one JSON object and nothing else:
{"answer": "<the reply to the visitor>", "remember": {"text": "<one durable decision worth remembering>", "kind": "decision"} | null}`,
  },
};

export function flattenHits(search) {
  const r = search?.results ?? search ?? {};
  const memory = (r.memory ?? []).map((m) => ({ text: m.memory ?? m.content ?? '', score: m.score, at: m.created_at }));
  const knowledge = (r.knowledge_base ?? []).map((k) => ({ text: k.content ?? k.text ?? k.title ?? '', score: k.score, at: k.created_at }));
  const conversation = (r.conversation?.hits ?? []).map((c) => ({ text: c.content ?? c.text ?? '', score: c.score, at: c.created_at }));
  return [...memory, ...knowledge, ...conversation].filter((h) => h.text);
}

export function buildContext(hits) {
  if (!hits?.length) return 'No stored decisions matched this question.';
  return hits
    .map((h, i) => {
      const when = h.at ? ` (${String(h.at).slice(0, 10)})` : '';
      return `[${i + 1}]${when} ${h.text}`;
    })
    .join('\n');
}

export function traceEntry(step, detail, extra = {}) {
  return { at: new Date().toISOString(), step, detail, ...extra };
}

const trace = [];
function record(entry) {
  trace.push(entry);
  if (trace.length > 200) trace.shift();
  return entry;
}

export function retrievalAnswer(agent, hits) {
  if (!hits.length) {
    return 'I have no stored decision on that yet. Tell me once and I will keep it: the studio memory is empty for this question.';
  }
  const lines = hits.slice(0, 3).map((h) => `- ${h.text}`);
  return `From the studio memory (${agent === 'quote' ? 'quoting' : 'print and production'}):\n${lines.join('\n')}\n\nThis answer comes from what the studio already decided, not from a guess.`;
}

export function rememberRule(text) {
  const m = text.match(/^\s*remember(?: that)?[: ]+(.+)$/i);
  return m ? m[1].trim() : null;
}

async function callModel(messages) {
  if (!config.modelKey || !config.model) return null;
  const res = await fetch(`${config.modelBase.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.modelKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: config.model, messages, temperature: 0.2 }),
  });
  if (!res.ok) throw new Error(`model HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return { text: data.choices?.[0]?.message?.content ?? '', usage: data.usage ?? null };
}

export function createMeko() {
  return new Meko({ url: config.mekoUrl, key: config.mekoKey });
}

async function turn({ agent = 'quote', text, conversationId }) {
  const spec = AGENTS[agent];
  if (!spec) throw new Error(`unknown agent: ${agent}`);
  if (!text?.trim()) throw new Error('empty message');
  const meko = createMeko();

  const search = await meko.tool('context_search', {
    datapack_id: config.datapack,
    conversation_id: conversationId,
    query: text,
    limit: 6,
  });
  const hits = flattenHits(search);
  record(traceEntry('context_search', text, { hits: hits.length }));

  const messages = [
    { role: 'system', content: spec.system },
    { role: 'system', content: `Studio memory retrieved for this turn:\n${buildContext(hits)}` },
    { role: 'user', content: text },
  ];
  const model = await callModel(messages);
  let parsed;
  if (model) {
    record(traceEntry('model', agent, { model: config.model, tokens: model.usage?.total_tokens ?? null }));
    parsed = extractJson(model.text) ?? { answer: model.text.trim(), remember: null };
  } else {
    record(traceEntry('retrieval-only', agent, { hits: hits.length }));
    const explicit = rememberRule(text);
    parsed = { answer: retrievalAnswer(agent, hits), remember: explicit ? { text: explicit } : null };
  }
  const usage = model?.usage ?? null;
  if (parsed.remember?.text) {
    await meko.tool('memory_add', {
      datapack_id: config.datapack,
      conversation_id: conversationId,
      text: parsed.remember.text,
      metadata: { source_agent: agent, kind: parsed.remember.kind ?? 'decision' },
    });
    record(traceEntry('memory_add', parsed.remember.text, { agent }));
  }

  return {
    answer: parsed.answer ?? '',
    used: hits.map((h) => h.text),
    wrote: parsed.remember?.text ?? null,
    tokens: usage?.total_tokens ?? null,
  };
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = join(ROOT, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, { ok: true, datapack: Boolean(config.datapack), model: Boolean(config.model && config.modelKey), agents: Object.keys(AGENTS) });
    }
    if (req.method === 'GET' && url.pathname === '/api/trace') return json(res, 200, { trace });
    if (req.method === 'GET' && url.pathname === '/api/memories') {
      const meko = createMeko();
      const out = await meko.tool('memory_get_all', { datapack_id: config.datapack, conversation_id: url.searchParams.get('conversation_id') ?? '' });
      return json(res, 200, out);
    }
    if (req.method === 'POST' && url.pathname === '/api/turn') {
      const body = await readBody(req);
      return json(res, 200, await turn(body));
    }
    if (req.method === 'POST' && url.pathname === '/api/conversation') {
      const meko = createMeko();
      return json(res, 200, await meko.tool('conversation_create', { datapack_id: config.datapack, title: 'Studio memory' }));
    }
    return serveStatic(url.pathname, res);
  } catch (err) {
    record(traceEntry('error', String(err.message ?? err)));
    return json(res, 500, { error: String(err.message ?? err) });
  }
});

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) reject(new Error('body too large')); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

if (process.env.NODE_ENV !== 'test') {
  server.listen(config.port, () => {
    console.log(`studio-memory on http://127.0.0.1:${config.port}`);
    console.log(`meko: ${config.mekoUrl} datapack: ${config.datapack ? 'set' : 'MISSING'} model: ${config.model || 'MISSING'}`);
  });
}
export { server, config };
