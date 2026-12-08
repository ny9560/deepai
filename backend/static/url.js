/* ============================================================
   url.js — DeepShield URL Safety Checker
   All fetch/API logic preserved. Display functions updated.
   ============================================================ */

const urlInput  = document.getElementById('urlInput');
const checkBtn  = document.getElementById('checkBtn');
const urlResults = document.getElementById('urlResults');

// Button + Enter key
checkBtn.addEventListener('click', () => checkUrl());
urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') checkUrl(); });

/* ──────────────────────────────────────────
   API call (unchanged)
   ────────────────────────────────────────── */
async function checkUrl() {
  const url = urlInput.value.trim();
  if (!url) return;

  checkBtn.disabled = true;
  checkBtn.innerHTML = `<div class="btn-spinner"></div> Analyzing…`;
  urlResults.style.display = 'none';

  try {
    const response = await fetch('/check-url', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': typeof getCsrfToken === 'function' ? getCsrfToken() : ''
      },
      body: JSON.stringify({ url })
    });
    const data = await response.json();
    displayUrlResult(data);
  } catch (err) {
    console.error('URL check error:', err);
  } finally {
    checkBtn.disabled = false;
    checkBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg> Analyze URL`;
  }
}

/* ──────────────────────────────────────────
   displayUrlResult — updated HTML
   ────────────────────────────────────────── */
function displayUrlResult(data) {
  const verdictColorMap = {
    'Safe':      { color: '#00FF9D', badge: 'badge-safe',      risk: 'safe'      },
    'Caution':   { color: '#FFD32A', badge: 'badge-caution',   risk: 'caution'   },
    'Dangerous': { color: '#FF4757', badge: 'badge-dangerous', risk: 'dangerous' },
  };

  const vm    = verdictColorMap[data.verdict] || verdictColorMap['Caution'];
  const color = vm.color;

  // Track in localStorage
  if (typeof trackScan === 'function') {
    const detail = `${data.verdict} · Score: ${data.score}/100 · ${data.domain}`;
    trackScan('url', vm.risk, detail);
  }

  const flagsHTML = data.flags.map(f => `
    <div class="detection-item ${data.verdict === 'Safe' ? 'detection-clear' : 'detection-found'}" style="flex-direction:column;align-items:flex-start;gap:4px;">
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="font-size:15px;">${data.verdict === 'Safe' ? '✅' : '⚠️'}</span>
        <span style="font-size:13px;color:var(--text-secondary);">${f}</span>
      </div>
    </div>`).join('');

  const shortenerNote = data.is_shortener
    ? `<div class="critical-warning">🔗 This is a URL shortener — the true destination is hidden. Use a URL preview tool before visiting.</div>`
    : '';

  const scoreLabel = data.score >= 80 ? 'Safe' : data.score >= 50 ? 'Caution' : 'Dangerous';

  urlResults.innerHTML = `
    ${shortenerNote}

    <div class="result-card">
      <h3>🔗 URL Verdict</h3>
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px;">
        <span class="badge ${vm.badge}">${data.verdict.toUpperCase()}</span>
        <span style="color:var(--text-muted);font-size:13px;">Safety score: ${data.score}/100</span>
      </div>
      <div class="risk-bar-track">
        <div class="risk-bar-fill" style="width:${data.score}%; background:${color};"></div>
      </div>
      <div style="margin-top:16px;display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:8px;padding:12px;">
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Domain</div>
          <div style="font-size:14px;font-weight:700;color:var(--text-primary);font-family:'JetBrains Mono',monospace;word-break:break-all;">${data.domain || '—'}</div>
        </div>
        <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:8px;padding:12px;">
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Assessment</div>
          <div style="font-size:14px;font-weight:700;color:${color};">${scoreLabel}</div>
        </div>
      </div>
    </div>

    <div class="result-card">
      <h3>🔍 Analysis Details</h3>
      ${flagsHTML}
    </div>
  `;

  urlResults.style.display = 'block';
}