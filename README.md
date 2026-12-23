# Studio memory

Two agents for a one-person design studio share one Meko datapack. A decision saved by the quoting agent is honoured by the print-spec agent in a later session, and every turn shows what it retrieved and what it wrote.

Built for [ContextCon: Remember Everything](https://www.hackerearth.com/community/challenges/hackathon/contextcon-remember-everything/) (Yugabyte / Meko).

## What it does

- **Quote agent** prices from the studio's own rate card and from decisions already in memory.
- **Print-spec agent** answers paper, bleed, ink, folds, file formats and Arabic typesetting, and honours the same memory.
- Every turn calls Meko's `context_search` before answering, and can call `memory_add` to keep a durable decision.
- The right-hand panel shows, per turn, the memories that were retrieved, the memory that was written, and a step-by-step trace (`context_search`, model, `memory_add`).

No mock: the memory calls are real Meko calls. With no model key set, the agents answer from retrieved memory alone, so the Meko layer can be checked on its own.

## Run it

You need a Meko datapack. Either Meko Cloud (free tier, `https://cloud.mekodata.ai`) or the open-source server (`curl -fsSL https://mekodata.ai/install.sh | sh && meko start`, REST and MCP on `http://127.0.0.1:7777`).

```sh
export MEKO_MCP_URL="https://mcp.mekodata.ai/mcp"   # or http://127.0.0.1:7777/mcp
export MEKO_API_KEY="mko_tkn_..."                    # Settings > API Keys, or `meko token` locally
export MEKO_DATAPACK_ID="<datapack uuid>"

# optional: any OpenAI-compatible model. Without it the agents answer from memory only.
export MODEL_BASE="https://openrouter.ai/api/v1"
export MODEL_KEY="..."
export MODEL_NAME="..."

node server.js      # http://127.0.0.1:4318
node --test         # 13 tests, no dependencies
```

Node 22 or newer. No dependencies, no build step.

## How it uses Meko

| Meko feature | Where |
| --- | --- |
| Datapack | one per studio; both agents point at the same one |
| `context_search` | before every answer; memory, knowledge base and past conversation in one call |
| `memory_add` | when a turn produces a decision worth keeping, with the source agent in metadata |
| Conversations | one conversation per session, so the trace and the thread line up |
| Decision trace | the `trace` endpoint and the right-hand panel show each step of a turn |

The MCP client (`mcp.js`) speaks JSON-RPC 2.0 to Meko over streamable HTTP and reads either an SSE frame or a plain JSON body, because Meko Cloud answers in SSE and a local Meko answers in JSON.

## What it does not do

- No embeddings of its own and no vector store: retrieval is Meko's.
- No hosted demo with a shared key. The repo runs locally against your own datapack, and the video walks through a real run.
- The free Meko Cloud account used to develop this would not finish provisioning its default datapack (the portal stayed on "Setting up your default datapack..." and `POST /api/v1/datapacks` returned `INTERNAL_ERROR`), so the run in the video and the tests above are against Meko's open-source server, same product, Apache 2.0. The code is unchanged between the two.

## The two pages

- `index.html` - the recorded-run replay that GitHub Pages serves. It loads `session.json`, a real session captured against Meko's open-source server on 23 Dec 2026, and replays it with the same trace. It is labelled as a replay on the page itself.
- `app.html` - the live app. The server serves it at `/`; it talks to `/api/*` and needs a real Meko datapack behind it.

## Files

- `server.js` - HTTP server, the two agents, the turn pipeline, the trace
- `mcp.js` - the Meko MCP client and the reply parser
- `app.html`, `app.js` - the live page: chat, retrieved memory, written memory, trace
- `index.html`, `replay.js`, `session.json` - the recorded-run replay for Pages
- `styles.css` - shared styling
- `engine.test.js` - tests for the MCP parser, the context builder and the agent specs

MIT, see LICENSE.
