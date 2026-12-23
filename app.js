const state = { agent: 'quote', conversationId: localStorage.getItem('sm_conv') || '' };
const $ = (id) => document.getElementById(id);

function line(who, body, cls = '') {
  const el = document.createElement('div');
  el.className = `msg ${cls}`;
  el.innerHTML = `<div class="who"></div><div class="body"></div>`;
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

async function refreshTrace() {
  try {
    const { trace } = await (await fetch('/api/trace')).json();
    fillList('trace', trace.slice(-12), (t) => `${t.step} - ${t.detail}${t.hits !== undefined ? ` (${t.hits} hits)` : ''}${t.tokens ? ` (${t.tokens} tokens)` : ''}`);
  } catch { /* keep the panel quiet */ }
}

async function ensureConversation() {
  if (state.conversationId) return state.conversationId;
  const res = await fetch('/api/conversation', { method: 'POST' });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  state.conversationId = data.conversation_id || data.id || data.data?.conversation_id || '';
  if (state.conversationId) localStorage.setItem('sm_conv', state.conversationId);
  return state.conversationId;
}

document.querySelectorAll('.agent').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.agent').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.agent = btn.dataset.agent;
  });
});

$('reset').addEventListener('click', () => {
  state.conversationId = '';
  localStorage.removeItem('sm_conv');
  $('log').innerHTML = '';
  fillList('used', [], String); fillList('wrote', [], String);
  line('studio', 'New session. The memory in Meko stays - only this conversation is fresh.');
});

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (!text) return;
  $('text').value = '';
  line('you', text, 'user');
  try {
    await ensureConversation();
    const res = await fetch('/api/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: state.agent, text, conversationId: state.conversationId }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    line(state.agent === 'quote' ? 'quote agent' : 'print-spec agent', data.answer);
    fillList('used', data.used || [], String);
    fillList('wrote', data.wrote ? [data.wrote] : [], String);
    await refreshTrace();
  } catch (err) {
    line('error', String(err.message || err), 'err');
  }
});

(async () => {
  try {
    const health = await (await fetch('/api/health')).json();
    $('health').textContent = `Meko datapack: ${health.datapack ? 'connected' : 'missing'} - model: ${health.model ? 'set' : 'missing'}`;
    if (!health.datapack) $('health').classList.add('err');
  } catch { $('health').textContent = 'server not reachable'; }
})();
