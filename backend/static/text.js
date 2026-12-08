/* ============================================================
   text.js — DeepShield Text Privacy Scanner
   All fetch/API logic preserved. Display functions updated.
   ============================================================ */

const textInput    = document.getElementById('textInput');
const textResults  = document.getElementById('textResults');
const scanTextBtn  = document.getElementById('scanTextBtn');

// Button click
scanTextBtn.addEventListener('click', () => {
  const value = textInput.value.trim();
  if (!value) { textResults.style.display = 'none'; return; }
  scanText(value);
});

// Ctrl+Enter support
textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) {
    const value = textInput.value.trim();
    if (value) scanText(value);
  }
});

/* ──────────────────────────────────────────
   API call (unchanged)
   ────────────────────────────────────────── */
async function scanText(text) {
  scanTextBtn.disabled = true;
  scanTextBtn.innerHTML = `<div class="btn-spinner"></div> Scanning…`;

  try {
    const response = await fetch('/scan-text', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': typeof getCsrfToken === 'function' ? getCsrfToken() : ''
      },
      body: JSON.stringify({ text })
    });
    const data = await response.json();
    displayTextResults(data);
  } catch (err) {
    console.error('Text scan error:', err);
  } finally {
    scanTextBtn.disabled = false;
    scanTextBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg> Scan for Sensitive Data`;
  }
}

/* ──────────────────────────────────────────
   displayTextResults — updated HTML
   ────────────────────────────────────────── */
const categoryIcons = {
  emails: '📧', phone_numbers: '📱', urls: '🔗', api_keys: '🔑', passwords: '🔒'
};

function displayTextResults(data) {
  const riskLevel  = (data.risk_level || 'low').toLowerCase();
  const riskColorMap = { high: 'var(--color-danger)', medium: 'var(--color-warning)', low: 'var(--color-success)' };
  const riskColor  = riskColorMap[riskLevel] || 'var(--color-success)';
  const badgeClass = riskLevel === 'high' ? 'badge-high' : riskLevel === 'medium' ? 'badge-medium' : 'badge-low';

  // Track in localStorage
  if (typeof trackScan === 'function') {
    const detail = `${data.total_found} item(s) found — ${data.risk_level} Risk (${data.risk_score}/100)`;
    trackScan('text', riskLevel, detail);
  }

  // Detection items
  let detectionsHTML = '';
  for (const [category, items] of Object.entries(data.detections)) {
    const label = category.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const icon  = categoryIcons[category] || '•';
    if (items.length > 0) {
      detectionsHTML += `
        <div class="detection-item detection-found">
          <span class="detection-icon">${icon}</span>
          <span class="detection-label">${label}</span>
          <span class="detection-value" title="${items.join(', ')}">${items.join(', ')}</span>
          <span class="status-tag status-flagged">FOUND</span>
        </div>`;
    } else {
      detectionsHTML += `
        <div class="detection-item detection-clear">
          <span class="detection-icon">${icon}</span>
          <span class="detection-label">${label}</span>
          <span class="detection-value">Not detected</span>
          <span class="status-tag status-clear">CLEAR</span>
        </div>`;
    }
  }

  // Redaction card
  const redactionCard = data.total_found > 0 ? `
    <div class="result-card">
      <h3>🔒 Redacted Version</h3>
      <pre style="color:var(--text-secondary); font-family:'JetBrains Mono',monospace; font-size:12.5px; white-space:pre-wrap; word-break:break-word; line-height:1.65; max-height:300px; overflow-y:auto;">${escapeHtmlDisplay(data.redacted_text)}</pre>
      <button id="copyBtn" class="copy-btn">📋 Copy Redacted Text</button>
    </div>` : '';

  textResults.innerHTML = `
    <div class="result-card">
      <h3>⚠️ Risk Assessment</h3>
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px;">
        <span class="badge ${badgeClass}">${data.risk_score}/100 — ${data.risk_level} Risk</span>
        <span style="font-size:13px;color:var(--text-muted);">${data.total_found} sensitive item(s) detected</span>
      </div>
      <div class="risk-bar-track">
        <div class="risk-bar-fill" style="width:${data.risk_score}%; background:${riskColor};"></div>
      </div>
    </div>

    <div class="result-card">
      <h3>🔐 Detailed Breakdown</h3>
      ${detectionsHTML}
    </div>

    ${redactionCard}
  `;

  textResults.style.display = 'block';

  if (data.total_found > 0) {
    document.getElementById('copyBtn').addEventListener('click', () => {
      navigator.clipboard.writeText(data.redacted_text);
      const btn = document.getElementById('copyBtn');
      btn.textContent = '✓ Copied!';
      setTimeout(() => { btn.textContent = '📋 Copy Redacted Text'; }, 1500);
    });
  }
}

function escapeHtmlDisplay(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}