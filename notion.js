// notion.js — Notion API helper
// Formats and sends highlight data to a Notion database.

const NOTION_API     = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

/**
 * Creates a new page in the configured Notion database.
 * Throws on non-OK HTTP responses so callers can queue for retry.
 */
export async function createNotionPage(apiKey, databaseId, highlight) {
  const { text, url, domain, title, note, tags, heading } = highlight;

  const pageTitle = text.length > 80 ? text.slice(0, 77) + '...' : text;

  const body = {
    parent: { database_id: databaseId },
    properties: {
      'Title': {
        title: [{ text: { content: pageTitle } }],
      },
      'Highlight': {
        rich_text: [{ text: { content: text } }],
      },
      'URL': {
        url: url || null,
      },
      'Domain': {
        rich_text: [{ text: { content: domain || '' } }],
      },
      'Page Title': {
        rich_text: [{ text: { content: title || '' } }],
      },
      'Note': {
        rich_text: [{ text: { content: note || '' } }],
      },
      'Tags': {
        multi_select: parseTags(tags).map(name => ({ name })),
      },
      'Heading': {
        rich_text: [{ text: { content: heading || '' } }],
      },
    },
  };

  const res = await fetch(`${NOTION_API}/pages`, {
    method: 'POST',
    headers: {
      'Authorization':   `Bearer ${apiKey}`,
      'Notion-Version':  NOTION_VERSION,
      'Content-Type':    'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    // Parse Notion's error message when available
    const err = await res.json().catch(() => ({}));
    throw new Error(
      `Notion ${res.status}: ${err.message || err.code || res.statusText}`
    );
  }

  return res.json();
}

/**
 * Validates credentials by fetching the database metadata.
 * Returns the database title on success, throws on failure.
 */
export async function testConnection(apiKey, databaseId) {
  const res = await fetch(`${NOTION_API}/databases/${databaseId}`, {
    headers: {
      'Authorization':  `Bearer ${apiKey}`,
      'Notion-Version': NOTION_VERSION,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      `Notion ${res.status}: ${err.message || err.code || res.statusText}`
    );
  }

  const db = await res.json();
  return db.title?.[0]?.plain_text || 'Untitled Database';
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseTags(tags) {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags.map(t => t.trim()).filter(Boolean);
  return String(tags).split(',').map(t => t.trim()).filter(Boolean);
}
