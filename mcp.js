// Minimal MCP client for Meko Cloud (streamable HTTP, JSON-RPC 2.0 over SSE).
export class Meko {
  constructor({ url, key, userAgent = 'studio-memory/1.0' }) {
    this.url = url; this.key = key; this.ua = userAgent; this.id = 0;
  }

  async rpc(method, params = {}) {
    const body = JSON.stringify({ jsonrpc: '2.0', id: ++this.id, method, params });
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.key}`,
        'User-Agent': this.ua,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body,
    });
    if (!res.ok) throw new Error(`MCP ${method} HTTP ${res.status}`);
    const text = await res.text();
    const payload = parseSse(text);
    if (payload.error) throw new Error(`MCP ${method}: ${payload.error.message}`);
    return payload.result;
  }

  async tool(name, args = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args });
    const first = result?.content?.[0]?.text ?? '';
    let parsed;
    try { parsed = JSON.parse(first); } catch { parsed = { text: first }; }
    if (result?.isError) throw new Error(`Meko tool ${name}: ${first}`);
    if (parsed && parsed.error) throw new Error(`Meko tool ${name}: ${parsed.error} ${parsed.detail ?? ''}`);
    return parsed;
  }
}

// An SSE body is "event: message\ndata: {...}\n\n". Take the last JSON data line.
export function parseSse(text) {
  if (!text) throw new Error('empty MCP response');
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed);
  const lines = trimmed.split(/\r?\n/).filter((l) => l.startsWith('data:'));
  if (!lines.length) throw new Error('no data frame in MCP response');
  return JSON.parse(lines[lines.length - 1].slice(5).trim());
}

// Model replies are asked for one JSON object; tolerate a fenced block or stray prose.
export function extractJson(reply) {
  const fence = reply.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fence ? fence[1] : reply;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(candidate.slice(start, end + 1)); } catch { return null; }
}
