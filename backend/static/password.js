/* ============================================================
   password.js — DeepShield Password Checker
   All fetch/API logic preserved. Display functions updated.
   ============================================================ */

const passwordInput  = document.getElementById('passwordInput');
const toggleBtn      = document.getElementById('toggleVisibility');
const pwResults      = document.getElementById('pwResults');
const checkPwBtn     = document.getElementById('checkPwBtn');

// Show/hide toggle
toggleBtn.addEventListener('click', () => {
  const isText = passwordInput.type === 'text';
  passwordInput.type = isText ? 'password' : 'text';
  toggleBtn.textContent = isText ? '👁' : '🙈';
});

// Enter key support
passwordInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const v = passwordInput.value; if (v) checkPassword(v); }
});

// Button click
checkPwBtn.addEventListener('click', () => {
  const value = passwordInput.value;
  if (!value) return;
  checkPassword(value);
});

/* ──────────────────────────────────────────
   API call (unchanged)
   ────────────────────────────────────────── */
async function checkPassword(password) {
  checkPwBtn.disabled = true;
  checkPwBtn.innerHTML = `<div class="btn-spinner"></div> Analyzing…`;

  try {
    const response = await fetch('/check-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRFToken': typeof getCsrfToken === 'function' ? getCsrfToken() : ''
      },
      body: JSON.stringify({ password })
    });
    const data = await response.json();
    displayPasswordResult(data);
  } catch (err) {
    console.error('Password check error:', err);
  } finally {
    checkPwBtn.disabled = false;
    checkPwBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Analyze Password`;
  }
}

/* ──────────────────────────────────────────
   displayPasswordResult — updated HTML
   ────────────────────────────────────────── */
function displayPasswordResult(data) {
  const ratingColorMap = {
    'Weak': 'var(--color-danger)',
    'Fair': 'var(--color-warning)',
    'Strong': 'var(--color-success)',
    'Very Strong': 'var(--color-success)'
  };
  const ratingBadgeMap = {
    'Weak': 'badge-high',
    'Fair': 'badge-medium',
    'Strong': 'badge-low',
    'Very Strong': 'badge-low'
  };
  const riskLevelMap = {
    'Weak': 'high', 'Fair': 'medium', 'Strong': 'low', 'Very Strong': 'low'
  };

  const color      = ratingColorMap[data.rating] || 'var(--text-muted)';
  const badgeClass = ratingBadgeMap[data.rating]  || 'badge-medium';
  const riskLevel  = riskLevelMap[data.rating]    || 'medium';

  // Track in localStorage
  if (typeof trackScan === 'function') {
    const detail = `Score: ${data.score}/100 — ${data.rating} | Crack time: ${data.crack_time}`;
    trackScan('password', riskLevel, detail);
  }

  const strengthsHTML = data.strengths.length
    ? data.strengths.map(s => `<li class="strength-item">${s}</li>`).join('')
    : `<li class="strength-item" style="opacity:.5">None yet — keep improving!</li>`;

  const issuesHTML = data.issues.length
    ? data.issues.map(i => `<li class="issue-item">${i}</li>`).join('')
    : `<li class="strength-item">No issues detected — great password!</li>`;

  const commonWarning = data.is_common
    ? `<div class="critical-warning">🚨 This password appears in major data breach lists — change it immediately on any site where you use it.</div>`
    : '';

  const passphraseTag = data.is_passphrase
    ? `<span class="badge badge-low" style="margin-left:8px;">Passphrase Detected</span>`
    : '';

  pwResults.innerHTML = `
    ${commonWarning}

    <div class="result-card">
      <h3>🔑 Strength Rating</h3>
      <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
        <span class="badge ${badgeClass}">${data.rating}</span>
        <span style="color:var(--text-muted);font-size:13px;">Score: ${data.score}/100</span>
        ${passphraseTag}
      </div>
      <div class="risk-bar-track">
        <div class="risk-bar-fill" style="width:${data.score}%; background:${color};"></div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-top:18px;">
        <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:8px;padding:12px;">
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Estimated Crack Time</div>
          <div style="font-size:18px;font-weight:800;color:${color};">${data.crack_time}</div>
        </div>
        <div style="background:rgba(255,255,255,0.03);border:1px solid var(--border-subtle);border-radius:8px;padding:12px;">
          <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">Entropy</div>
          <div style="font-size:18px;font-weight:800;color:var(--color-primary);">${data.entropy_bits} bits</div>
        </div>
      </div>
    </div>

    <div class="result-card">
      <h3>✅ What's Working</h3>
      <ul class="feedback-list">${strengthsHTML}</ul>
    </div>

    <div class="result-card">
      <h3>⚠ Recommendations</h3>
      <ul class="feedback-list">${issuesHTML}</ul>
    </div>
  `;

  pwResults.style.display = 'block';
}