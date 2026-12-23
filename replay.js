const $ = (id) => document.getElementById(id);
let session = null;
let index = 0;

function line(who, body, cls = '') {
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  el.innerHTML = '<div class="who"></div><div class="body"></div>';
  el.querySelector('.who').textContent = who;
  el.querySelector('.body').textContent = body;
  $('log').appendChild(el);
  $('log').scrollTop = $('log').scrollHeight;
}

function fillList(id, items, render) {
  const ul = $(id);
  ul.innerHTML = '';
  if (!items.length) { ul.className = 'list muted'; ul.innerHTML = '<li>Nothing yet.</li>'; return; }
  ul.className = 'list';
  for (const item of items) {
    const li = document.createElement('li');
    li.textContent = render(item);
    ul.appendChild(li);
  }
}

function traceFor(upTo) {
  const steps = [];
  for (let i = 0; i <= upTo && i < session.turns.length; i += 1) {
    const agent = session.turns[i].agent;
    steps.push({ step: 'context_search', detail: session.turns[i].text, hits: (session.turns[i].response.used || []).length });
    steps.push({ step: 'retrieval-only', detail: agent, hits: (session.turns[i].response.used || []).length });
    if (session.turns[i].response.wrote) steps.push({ step: 'memory_add', detail: session.turns[i].response.wrote, agent });
  }
  return steps;
}

function renderTurn(i) {
  const t = session.turns[i];
  line('you', t.text, 'user');
  line(t.agent === 'quote' ? 'quote agent' : 'print-spec agent', t.response.answer);
  fillList('used', t.response.used || [], String);
  fillList('wrote', t.response.wrote ? [t.response.wrote] : [], String);
  fillList('trace', traceFor(i), (s) => `${s.step} - ${s.detail}${s.hits !== undefined ? ` (${s.hits} hits)` : ''}`);
  $('status').textContent = `Turn ${i + 1} of ${session.turns.length} - captured ${session.captured_at} against ${session.meko}`;
}

function next() {
  if (!session || index >= session.turns.length) return false;
  renderTurn(index);
  index += 1;
  return index < session.turns.length;
}

function reset() {
  index = 0;
  $('log').innerHTML = '';
  fillList('used', [], String); fillList('wrote', [], String); fillList('trace', [], String);
  $('status').textContent = 'Four turns. Two agents. One memory.';
}

async function play() {
  reset();
  while (next()) {
    await new Promise((r) => setTimeout(r, 1600));
  }
}

$('play').addEventListener('click', play);
$('step').addEventListener('click', () => { if (!session) return; next(); });
$('again').addEventListener('click', reset);

(async () => {
  try {
    session = await (await fetch('session.json')).json();
    $('status').textContent = `Session loaded: ${session.turns.length} turns, captured ${session.captured_at}. Press play.`;
  } catch {
    $('status').textContent = 'session.json did not load - open this page from the repo root.';
  }
})();
