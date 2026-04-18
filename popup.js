// popup.js — Drives the extension popup.
// Reads chrome.storage.local directly (no import needed in popup context).

// ── Tab routing ───────────────────────────────────────────────────────────────

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
  });
});

// ── Settings ──────────────────────────────────────────────────────────────────

async function loadSettings() {
  const { nh_settings: s = {} } = await chrome.storage.local.get('nh_settings');
  document.getElementById('api-key').value     = s.apiKey     || '';
  document.getElementById('database-id').value = s.databaseId || '';
}

document.getElementById('save-settings-btn').addEventListener('click', async () => {
  const apiKey     = document.getElementById('api-key').value.trim();
  const databaseId = document.getElementById('database-id').value.trim();

  if (!apiKey || !databaseId) {
    setStatus('settings-status', 'Both fields are required', 'error');
    return;
  }

  await chrome.storage.local.set({ nh_settings: { apiKey, databaseId } });
  setStatus('settings-status', 'Settings saved!', 'success');

  // Kick off a queue retry now that credentials exist
  chrome.runtime.sendMessage({ type: 'SAVE_ALL_QUEUE' }).catch(() => {});
});

document.getElementById('test-connection-btn').addEventListener('click', async () => {
  const apiKey     = document.getElementById('api-key').value.trim();
  const databaseId = document.getElementById('database-id').value.trim();

  if (!apiKey || !databaseId) {
    setStatus('settings-status', 'Fill in both fields first', 'error');
    return;
  }

  setStatus('settings-status', 'Testing…', '');

  const result = await chrome.runtime.sendMessage({
    type: 'TEST_CONNECTION',
    apiKey,
    databaseId,
  });

  if (result.ok) {
    setStatus('settings-status', `Connected! Database: "${result.name}"`, 'success');
  } else {
    setStatus('settings-status', `Error: ${result.error}`, 'error');
  }
});

// Toggle API key visibility
document.getElementById('toggle-key').addEventListener('click', () => {
  const input = document.getElementById('api-key');
  input.type  = input.type === 'password' ? 'text' : 'password';
});

// ── Pending Queue ─────────────────────────────────────────────────────────────

async function loadQueue() {
  const { nh_queue: queue = [] } = await chrome.storage.local.get('nh_queue');

  const saveAllBtn = document.getElementById('save-all-btn');
  const listEl     = document.getElementById('queue-list');
  const pending    = queue.filter(i => !i.failed);

  saveAllBtn.style.display = pending.length > 0 ? '' : 'none';

  if (queue.length === 0) {
    listEl.innerHTML = '<p class="empty-state">No pending highlights</p>';
    return;
  }

  listEl.innerHTML = queue.map(item => `
    <div class="highlight-card ${item.failed ? 'failed' : ''}">
      <p class="hl-text">${escapeHtml(truncate(item.text, 100))}</p>
      <p class="hl-meta">
        ${escapeHtml(item.domain || '')}
        ${item.domain ? '·' : ''}
        ${formatDate(item.queuedAt)}
      </p>
      ${item.failed
        ? '<span class="badge-failed">Failed — max retries reached</span>'
        : item.retries > 0
          ? `<span class="badge-retry">Retry ${item.retries} / 5</span>`
          : ''}
    </div>
  `).join('');
}

document.getElementById('save-all-btn').addEventListener('click', async () => {
  const btn = document.getElementById('save-all-btn');
  btn.textContent = 'Saving…';
  btn.disabled    = true;

  const result = await chrome.runtime.sendMessage({ type: 'SAVE_ALL_QUEUE' });

  btn.textContent = 'Save All';
  btn.disabled    = false;

  await loadQueue();

  const msg = result.processed > 0
    ? `${result.processed} highlight${result.processed > 1 ? 's' : ''} saved!`
    : result.remaining > 0
      ? 'Could not reach Notion — will retry automatically'
      : 'Queue is empty';

  setStatus('queue-status', msg, result.processed > 0 ? 'success' : 'warn');
});

// ── Saved Highlights (cache) ──────────────────────────────────────────────────

async function loadCache() {
  const { nh_cache: cache = [] } = await chrome.storage.local.get('nh_cache');

  const clearBtn = document.getElementById('clear-cache-btn');
  const listEl   = document.getElementById('highlights-list');

  clearBtn.style.display = cache.length > 0 ? '' : 'none';

  if (cache.length === 0) {
    listEl.innerHTML = '<p class="empty-state">No saved highlights yet</p>';
    return;
  }

  listEl.innerHTML = cache.map(item => `
    <div class="highlight-card">
      <p class="hl-text">${escapeHtml(truncate(item.text, 100))}</p>
      <p class="hl-meta">
        <a href="${escapeHtml(item.url)}" target="_blank" class="hl-link"
           title="${escapeHtml(item.url)}">${escapeHtml(item.domain || item.url)}</a>
        · ${formatDate(item.savedAt || item.timestamp)}
      </p>
      ${item.note  ? `<p class="hl-note">${escapeHtml(item.note)}</p>` : ''}
      ${buildTags(item.tags)}
    </div>
  `).join('');
}

document.getElementById('clear-cache-btn').addEventListener('click', async () => {
  await chrome.storage.local.set({ nh_cache: [] });
  await loadCache();
});

function buildTags(tags) {
  const list = parseTags(tags);
  if (list.length === 0) return '';
  return `<div class="hl-tags">${list.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>`;
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function setStatus(id, msg, type) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.className   = `status-msg ${type}`;
  if (msg) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 5000);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(str, len) {
  str = String(str || '');
  return str.length > len ? str.slice(0, len - 1) + '…' : str;
}

function parseTags(tags) {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.map(t => String(t).trim()).filter(Boolean);
  return String(tags).split(',').map(t => t.trim()).filter(Boolean);
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      + ' '
      + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────

loadSettings();
loadQueue();
loadCache();
