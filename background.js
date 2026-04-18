// background.js — Service worker (MV3)
// Handles: context menu, keyboard commands, message routing, offline retry queue.

import { createNotionPage } from './notion.js';
import {
  getSettings,
  getQueue,
  addToQueue,
  removeFromQueue,
  updateQueueItem,
  addToCache,
  MAX_RETRIES,
} from './storage.js';

const RETRY_ALARM   = 'nh-retry';
const RETRY_PERIOD  = 2; // minutes between retry sweeps

// ── Initialisation ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id:       'save-to-notion',
    title:    'Save to Notion',
    contexts: ['selection'],
  });
  ensureAlarm();
});

// Service workers can be killed and restarted — re-register the alarm on wakeup.
chrome.runtime.onStartup.addListener(ensureAlarm);

// Also call on module load so the alarm survives rapid restarts.
ensureAlarm();

function ensureAlarm() {
  chrome.alarms.get(RETRY_ALARM, alarm => {
    if (!alarm) {
      chrome.alarms.create(RETRY_ALARM, { periodInMinutes: RETRY_PERIOD });
    }
  });
}

// ── Alarm → Queue Retry ───────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === RETRY_ALARM) processQueue();
});

// ── Context Menu ──────────────────────────────────────────────────────────────

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'save-to-notion' || !info.selectionText) return;
  chrome.tabs.sendMessage(tab.id, {
    type: 'OPEN_MODAL',
    text: info.selectionText,
  }).catch(() => {}); // tab may not have content script (e.g. chrome:// pages)
});

// ── Keyboard Command ──────────────────────────────────────────────────────────

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'save-highlight') return;
  chrome.tabs.sendMessage(tab.id, { type: 'OPEN_MODAL' }).catch(() => {});
});

// ── Message Router ────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  switch (msg.type) {
    case 'SAVE_HIGHLIGHT':
      handleSave(msg.highlight).then(sendResponse);
      return true; // async response — keep channel open

    case 'SAVE_ALL_QUEUE':
      processQueue().then(sendResponse);
      return true;

    case 'GET_QUEUE':
      getQueue().then(sendResponse);
      return true;

    case 'TEST_CONNECTION': {
      const { apiKey, databaseId } = msg;
      import('./notion.js').then(({ testConnection }) =>
        testConnection(apiKey, databaseId).then(
          name => sendResponse({ ok: true, name }),
          err  => sendResponse({ ok: false, error: err.message }),
        )
      );
      return true;
    }
  }
});

// ── Core Save Logic ───────────────────────────────────────────────────────────

async function handleSave(highlight) {
  const settings = await getSettings();

  // Not configured yet — store locally until the user adds credentials.
  if (!settings.apiKey || !settings.databaseId) {
    const item = await addToQueue(highlight);
    return { status: 'queued', reason: 'not_configured', id: item.id };
  }

  try {
    await createNotionPage(settings.apiKey, settings.databaseId, highlight);
    await addToCache(highlight);
    return { status: 'saved' };
  } catch (err) {
    // Network error, Notion outage, rate-limit, etc. → offline queue.
    const item = await addToQueue(highlight);
    return { status: 'queued', reason: 'api_error', error: err.message, id: item.id };
  }
}

// ── Offline Retry Queue ───────────────────────────────────────────────────────
// Called every RETRY_PERIOD minutes and on-demand via SAVE_ALL_QUEUE message.
// Uses exponential backoff; marks items as permanently failed after MAX_RETRIES.

async function processQueue() {
  const settings = await getSettings();
  if (!settings.apiKey || !settings.databaseId) return { processed: 0, remaining: 0 };

  const queue = await getQueue();
  if (queue.length === 0) return { processed: 0, remaining: 0 };

  const now      = Date.now();
  let processed  = 0;

  for (const item of queue) {
    if (item.failed)              continue; // permanently failed — user must clear manually
    if (item.nextRetry > now)     continue; // still in backoff window

    try {
      await createNotionPage(settings.apiKey, settings.databaseId, item);
      await removeFromQueue(item.id);
      await addToCache(item);
      processed++;
    } catch (err) {
      const retries = (item.retries || 0) + 1;

      if (retries >= MAX_RETRIES) {
        await updateQueueItem(item.id, {
          retries,
          failed:    true,
          lastError: err.message,
        });
      } else {
        // Backoff schedule (ms): 30s → 2m → 8m → 30m → 2h
        const delayMs = Math.min(30_000 * Math.pow(4, retries - 1), 7_200_000);
        await updateQueueItem(item.id, {
          retries,
          nextRetry: now + delayMs,
          lastError: err.message,
        });
      }
    }
  }

  const remaining = (await getQueue()).filter(i => !i.failed).length;
  return { processed, remaining };
}
