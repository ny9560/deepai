/* ============================================================
   script.js — DeepShield Image Analysis
   All fetch/API logic preserved. Display functions updated.
   ============================================================ */

const uploadBox    = document.getElementById('uploadBox');
const fileInput    = document.getElementById('fileInput');
const uploadPrompt = document.getElementById('uploadPrompt');
const previewImage = document.getElementById('previewImage');
const loadingMsg   = document.getElementById('loadingMsg');
const resultsDiv   = document.getElementById('results');
const analyzeBtn   = document.getElementById('analyzeBtn');

let selectedFile = null;

// Click upload zone → open file dialog
uploadBox.addEventListener('click', () => fileInput.click());

// Drag & drop
uploadBox.addEventListener('dragover', (e) => { e.preventDefault(); uploadBox.classList.add('dragging'); });
uploadBox.addEventListener('dragleave', () => uploadBox.classList.remove('dragging'));
uploadBox.addEventListener('drop', (e) => {
  e.preventDefault();
  uploadBox.classList.remove('dragging');
  const file = e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) handleFile(file);
});

// File selected via dialog
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (file) handleFile(file);
});

function handleFile(file) {
  selectedFile = file;
  previewImage.src = URL.createObjectURL(file);
  previewImage.style.display = 'block';
  uploadPrompt.style.display = 'none';
  resultsDiv.style.display = 'none';
  resultsDiv.innerHTML = '';
  analyzeBtn.style.display = 'inline-flex';
}

// Analyze button
analyzeBtn.addEventListener('click', async () => {
  if (!selectedFile) return;

  loadingMsg.style.display = 'flex';
  analyzeBtn.disabled = true;
  analyzeBtn.innerHTML = `<div class="btn-spinner"></div> Analyzing…`;
  resultsDiv.style.display = 'none';
  resultsDiv.innerHTML = '';
  uploadBox.classList.add('scanning');

  const formData = new FormData();
  formData.append('image', selectedFile);

  try {
    const response = await fetch('/analyze', {
      method: 'POST',
      headers: { 'X-CSRFToken': typeof getCsrfToken === 'function' ? getCsrfToken() : '' },
      body: formData
    });
    const data = await response.json();
    displayResults(data);
  } catch (err) {
    resultsDiv.innerHTML = `
      <div class="result-card">
        <h3>⚠ Error</h3>
        <p style="color:var(--color-danger)">Failed to analyze image. Please ensure the Flask server is running and try again.</p>
      </div>`;
    resultsDiv.style.display = 'block';
  } finally {
    loadingMsg.style.display = 'none';
    analyzeBtn.disabled = false;
    analyzeBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg> Analyze Image`;
    uploadBox.classList.remove('scanning');
  }
});

/* ──────────────────────────────────────────
   displayResults — updated HTML, same data
   ────────────────────────────────────────── */
function displayResults(data) {
  const isFake       = data.deepfake_label === 'fake';
  const badgeClass   = isFake ? 'badge-fake' : 'badge-real';
  const confidencePct = (data.deepfake_confidence * 100).toFixed(1);

  const riskLevel = data.risk.risk_level.toLowerCase();
  const riskColorMap = { high: '#FF4757', medium: '#FFD32A', low: '#00FF9D' };
  const riskColor = riskColorMap[riskLevel] || '#00FF9D';

  // Track scan in localStorage
  if (typeof trackScan === 'function') {
    const label = isFake ? 'fake' : 'real';
    const riskDisplay = `${data.deepfake_label.toUpperCase()} · ${data.risk.risk_level} Risk (${data.risk.overall_score}/100)`;
    trackScan('image', label, riskDisplay);
  }

  const categoryIcons = {
    emails: '📧', phone_numbers: '📱', urls: '🔗', api_keys: '🔑', passwords: '🔒'
  };

  // Annotated image card
  const annotatedImageHTML = data.annotated_image ? `
    <div class="result-card">
      <h3>🔍 Detected Text Regions</h3>
      <img src="data:image/jpeg;base64,${data.annotated_image}"
           style="width:100%; border-radius:10px; border:1px solid var(--border-card);">
      <p style="margin-top:10px; color:var(--text-muted); font-size:11.5px;">
        🔴 Red boxes = sensitive data · ⚪ Gray boxes = other text
      </p>
    </div>` : '';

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

  resultsDiv.innerHTML = `
    <div class="result-card">
      <h3>🤖 Deepfake Detection</h3>
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
        <span class="badge ${badgeClass}">${data.deepfake_label.toUpperCase()}</span>
        <span style="color:var(--text-muted); font-size:13px;">${confidencePct}% model confidence</span>
      </div>
      <div class="risk-bar-track" style="margin-top:14px;">
        <div class="risk-bar-fill"
             style="width:${confidencePct}%; background:${isFake ? 'var(--color-danger)' : 'var(--color-success)'};">
        </div>
      </div>
    </div>

    <div class="result-card">
      <h3>📝 Extracted Text</h3>
      <p style="color:var(--text-secondary); font-size:13px; font-family:'JetBrains Mono',monospace; line-height:1.7; white-space:pre-wrap; word-break:break-word;">${
        data.extracted_text || '<span style="color:var(--text-muted)">No text detected in image.</span>'
      }</p>
    </div>

    ${annotatedImageHTML}

    <div class="result-card">
      <h3>🔐 Sensitive Data Detected</h3>
      ${detectionsHTML}
    </div>

    <div class="result-card">
      <h3>⚠️ Overall Risk Score</h3>
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:12px;">
        <span class="badge badge-${riskLevel}">${data.risk.overall_score}/100 — ${data.risk.risk_level} Risk</span>
      </div>
      <div class="risk-bar-track">
        <div class="risk-bar-fill" style="width:${data.risk.overall_score}%; background:${riskColor};"></div>
      </div>
    </div>
  `;

  resultsDiv.style.display = 'block';
}