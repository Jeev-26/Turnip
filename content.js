// content.js — Injected into every page.
// Handles: text selection, floating modal (Shadow DOM), toast notifications.

(function () {
  'use strict';

  // Guard against double-injection (e.g. SPA navigation)
  if (window.__notionHighlighterLoaded) return;
  window.__notionHighlighterLoaded = true;

  let modalHost      = null; // the DOM element that hosts the Shadow Root
  let pendingCapture = null; // the highlight data being built

  // ── Message listener (from background.js) ──────────────────────────────────

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== 'OPEN_MODAL') return;

    // Background may pass pre-captured text (from context menu).
    // Keyboard command passes nothing — we read the live selection.
    const text = msg.text || getSelectedText();

    if (!text) {
      showToast('Select some text first', 'warn');
      return;
    }

    pendingCapture = buildCapture(text);
    openModal();
  });

  // ── Text & context capture ─────────────────────────────────────────────────

  function getSelectedText() {
    return (window.getSelection()?.toString() ?? '').trim();
  }

  function buildCapture(text) {
    return {
      text,
      url:       location.href,
      title:     document.title,
      domain:    location.hostname,
      heading:   getNearestHeading(),
      timestamp: new Date().toISOString(),
    };
  }

  // Walk up the DOM from the selection anchor to find the nearest H1/H2/H3.
  function getNearestHeading() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return '';

    let node = sel.getRangeAt(0).startContainer;

    // Walk ancestors
    while (node && node !== document.body) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = node.tagName;
        if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
          return node.textContent.trim().slice(0, 150);
        }
      }
      node = node.parentNode;
    }

    // Scan backwards through siblings for the closest heading above the selection
    const anchor = sel.getRangeAt(0).startContainer.parentElement;
    if (anchor) {
      let sib = anchor.previousElementSibling;
      while (sib) {
        const t = sib.tagName;
        if (t === 'H1' || t === 'H2' || t === 'H3') {
          return sib.textContent.trim().slice(0, 150);
        }
        sib = sib.previousElementSibling;
      }
    }

    return '';
  }

  // ── Modal ──────────────────────────────────────────────────────────────────

  function openModal() {
    closeModal(); // close any existing modal first

    const pos = getModalPosition();

    modalHost = document.createElement('div');
    modalHost.id = 'nh-modal-host';
    Object.assign(modalHost.style, {
      position: 'fixed',
      top:      `${pos.y}px`,
      left:     `${pos.x}px`,
      zIndex:   '2147483647',
    });
    document.body.appendChild(modalHost);

    // Shadow DOM prevents host-page CSS from leaking in.
    const shadow = modalHost.attachShadow({ mode: 'closed' });
    renderModal(shadow);
  }

  function getModalPosition() {
    const MODAL_W = 328;
    const MODAL_H = 230; // approximate
    const MARGIN  = 8;

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) {
      return {
        x: Math.round((window.innerWidth  - MODAL_W) / 2),
        y: Math.round((window.innerHeight - MODAL_H) / 2),
      };
    }

    const rect = sel.getRangeAt(0).getBoundingClientRect();

    let x = rect.left;
    let y = rect.bottom + 10;

    // Flip above if not enough room below
    if (y + MODAL_H > window.innerHeight - MARGIN) {
      y = rect.top - MODAL_H - 10;
    }

    // Clamp horizontally
    x = Math.max(MARGIN, Math.min(x, window.innerWidth - MODAL_W - MARGIN));
    y = Math.max(MARGIN, y);

    return { x, y };
  }

  function renderModal(shadow) {
    const preview = pendingCapture.text.length > 120
      ? pendingCapture.text.slice(0, 117) + '...'
      : pendingCapture.text;

    shadow.innerHTML = `
      <style>
        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        :host {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
          font-size: 13px;
          line-height: 1.5;
          color: #1a202c;
        }

        .modal {
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          box-shadow: 0 8px 32px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.08);
          padding: 14px 16px 12px;
          width: 328px;
        }

        .preview {
          background: #f7f6ff;
          border-left: 3px solid #7c3aed;
          border-radius: 0 4px 4px 0;
          padding: 7px 10px;
          font-size: 12px;
          color: #4a5568;
          margin-bottom: 12px;
          max-height: 56px;
          overflow: hidden;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
        }

        .field { margin-bottom: 9px; }

        label {
          display: block;
          font-size: 10px;
          font-weight: 700;
          color: #94a3b8;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          margin-bottom: 4px;
        }

        input {
          width: 100%;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
          padding: 6px 10px;
          font-size: 13px;
          color: #2d3748;
          background: #fff;
          outline: none;
          transition: border-color 0.15s, box-shadow 0.15s;
          font-family: inherit;
        }

        input:focus {
          border-color: #7c3aed;
          box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.12);
        }

        input::placeholder { color: #a0aec0; }

        .actions {
          display: flex;
          gap: 8px;
          justify-content: flex-end;
          margin-top: 12px;
          align-items: center;
        }

        .hint {
          font-size: 10px;
          color: #cbd5e0;
          margin-right: auto;
          user-select: none;
        }

        button {
          padding: 6px 14px;
          border-radius: 6px;
          border: none;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          font-family: inherit;
          transition: opacity 0.15s, transform 0.1s;
          white-space: nowrap;
        }

        button:active { transform: scale(0.97); }

        .btn-cancel {
          background: #f1f5f9;
          color: #64748b;
        }

        .btn-cancel:hover { background: #e2e8f0; }

        .btn-save {
          background: #7c3aed;
          color: #ffffff;
        }

        .btn-save:hover  { opacity: 0.88; }
        .btn-save:disabled { opacity: 0.55; cursor: not-allowed; }
      </style>

      <div class="modal" role="dialog" aria-label="Save to Notion">
        <div class="preview">${escapeHtml(preview)}</div>

        <div class="field">
          <label for="nh-note">Note</label>
          <input id="nh-note" type="text" placeholder="Quick insight or thought..." autocomplete="off" />
        </div>

        <div class="field">
          <label for="nh-tags">Tags</label>
          <input id="nh-tags" type="text" placeholder="research, ideas, work" autocomplete="off" />
        </div>

        <div class="actions">
          <span class="hint">↵ save · esc cancel</span>
          <button class="btn-cancel" id="nh-cancel">Cancel</button>
          <button class="btn-save"   id="nh-save">Save to Notion</button>
        </div>
      </div>
    `;

    const noteInput = shadow.getElementById('nh-note');
    const tagsInput = shadow.getElementById('nh-tags');
    const saveBtn   = shadow.getElementById('nh-save');
    const cancelBtn = shadow.getElementById('nh-cancel');

    saveBtn.addEventListener('click',   () => submitHighlight(shadow));
    cancelBtn.addEventListener('click', closeModal);

    noteInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitHighlight(shadow); }
      if (e.key === 'Escape') closeModal();
    });

    tagsInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submitHighlight(shadow); }
      if (e.key === 'Escape') closeModal();
    });

    noteInput.focus();
  }

  // ── Submit ─────────────────────────────────────────────────────────────────

  async function submitHighlight(shadow) {
    const saveBtn = shadow.getElementById('nh-save');
    const note    = shadow.getElementById('nh-note').value.trim();
    const tags    = shadow.getElementById('nh-tags').value.trim();

    saveBtn.textContent = 'Saving…';
    saveBtn.disabled    = true;

    const highlight = { ...pendingCapture, note, tags };

    let result;
    try {
      result = await chrome.runtime.sendMessage({ type: 'SAVE_HIGHLIGHT', highlight });
    } catch {
      closeModal();
      showToast('Extension error — please reload the page', 'error');
      return;
    }

    closeModal();

    if (result.status === 'saved') {
      showToast('Saved to Notion ✓', 'success');
    } else if (result.reason === 'not_configured') {
      showToast('Saved locally — add Notion credentials in the popup', 'warn');
    } else {
      showToast('Saved locally — will retry when online', 'warn');
    }
  }

  // ── Close modal ────────────────────────────────────────────────────────────

  function closeModal() {
    if (modalHost) {
      modalHost.remove();
      modalHost = null;
    }
  }

  // Close on outside click
  document.addEventListener('mousedown', e => {
    if (modalHost && !modalHost.contains(e.target)) closeModal();
  });

  // Close on Escape (global fallback when input doesn't have focus)
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modalHost) closeModal();
  });

  // ── Toast ──────────────────────────────────────────────────────────────────

  function showToast(message, type = 'success') {
    document.getElementById('nh-toast')?.remove();

    const COLORS = { success: '#059669', warn: '#d97706', error: '#dc2626' };

    const toast = document.createElement('div');
    toast.id = 'nh-toast';
    Object.assign(toast.style, {
      position:   'fixed',
      bottom:     '24px',
      right:      '24px',
      zIndex:     '2147483647',
      background: COLORS[type] || COLORS.success,
      color:      '#ffffff',
      padding:    '10px 16px',
      borderRadius: '8px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
      fontSize:   '13px',
      fontWeight: '500',
      boxShadow:  '0 4px 16px rgba(0,0,0,0.18)',
      animation:  'nh-slide-up 0.2s ease',
      maxWidth:   '320px',
    });
    toast.textContent = message;
    document.body.appendChild(toast);

    setTimeout(() => toast.remove(), 3200);
  }

  // ── Utilities ──────────────────────────────────────────────────────────────

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
})();
