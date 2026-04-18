// storage.js — All chrome.storage.local operations
// Used by background.js (ES module imports)

const KEYS = {
  SETTINGS:  'nh_settings',
  QUEUE:     'nh_queue',
  CACHE:     'nh_cache',
};

const MAX_CACHE_SIZE = 50;
const MAX_RETRIES    = 5;

// ── Settings ──────────────────────────────────────────────────────────────────

export async function getSettings() {
  const r = await chrome.storage.local.get(KEYS.SETTINGS);
  return r[KEYS.SETTINGS] || {};
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({ [KEYS.SETTINGS]: settings });
}

// ── Queue (pending highlights not yet sent to Notion) ─────────────────────────

export async function getQueue() {
  const r = await chrome.storage.local.get(KEYS.QUEUE);
  return r[KEYS.QUEUE] || [];
}

export async function addToQueue(highlight) {
  const queue = await getQueue();
  const item = {
    ...highlight,
    id:        `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    retries:   0,
    nextRetry: 0,          // epoch ms — 0 means "retry immediately"
    failed:    false,      // true after MAX_RETRIES exhausted
    queuedAt:  new Date().toISOString(),
  };
  queue.push(item);
  await chrome.storage.local.set({ [KEYS.QUEUE]: queue });
  return item;
}

export async function removeFromQueue(id) {
  const queue = await getQueue();
  await chrome.storage.local.set({
    [KEYS.QUEUE]: queue.filter(item => item.id !== id),
  });
}

export async function updateQueueItem(id, updates) {
  const queue = await getQueue();
  const idx = queue.findIndex(item => item.id === id);
  if (idx === -1) return;
  queue[idx] = { ...queue[idx], ...updates };
  await chrome.storage.local.set({ [KEYS.QUEUE]: queue });
}

// ── Cache (recently saved highlights for rediscovery) ─────────────────────────

export async function getCache() {
  const r = await chrome.storage.local.get(KEYS.CACHE);
  return r[KEYS.CACHE] || [];
}

export async function addToCache(highlight) {
  const cache = await getCache();
  cache.unshift({ ...highlight, savedAt: new Date().toISOString() });
  if (cache.length > MAX_CACHE_SIZE) cache.length = MAX_CACHE_SIZE;
  await chrome.storage.local.set({ [KEYS.CACHE]: cache });
}

export { MAX_RETRIES };
