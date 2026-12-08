/**
 * DeepShield — ds-core.js
 * Shared JS: Sidebar, Particles, LocalStorage stats, Animated counters
 */

/* ──────────────────────────────────────────
   1. LocalStorage Keys & Utilities
   ────────────────────────────────────────── */
const DS_KEYS = {
  totalScans:  'ds_totalScans',
  deepfakes:   'ds_deepfakesDetected',
  privacyRisks:'ds_privacyRisks',
  unsafeUrls:  'ds_unsafeUrls',
  scanHistory: 'ds_scanHistory',
};

/**
 * Increment a numeric localStorage key by 1.
 * @param {string} key
 * @returns {number} new value
 */
function dsIncrement(key) {
  const val = parseInt(localStorage.getItem(key) || '0', 10) + 1;
  localStorage.setItem(key, val);
  return val;
}

/**
 * Read all scan stats from localStorage.
 * @returns {{ totalScans, deepfakes, privacyRisks, unsafeUrls }}
 */
function getScanStats() {
  return {
    totalScans:   parseInt(localStorage.getItem(DS_KEYS.totalScans)   || '0', 10),
    deepfakes:    parseInt(localStorage.getItem(DS_KEYS.deepfakes)     || '0', 10),
    privacyRisks: parseInt(localStorage.getItem(DS_KEYS.privacyRisks) || '0', 10),
    unsafeUrls:   parseInt(localStorage.getItem(DS_KEYS.unsafeUrls)   || '0', 10),
  };
}

/**
 * Read scan history from localStorage (last 10 entries).
 * @returns {Array<{type, riskLevel, details, timestamp}>}
 */
function getScanHistory() {
  try {
    return JSON.parse(localStorage.getItem(DS_KEYS.scanHistory) || '[]');
  } catch { return []; }
}

/**
 * Record a scan result to localStorage.
 * Automatically increments relevant counters and appends to history.
 *
 * @param {'image'|'text'|'password'|'url'} type
 * @param {string} riskLevel  e.g. 'safe', 'low', 'medium', 'high', 'dangerous', 'critical'
 * @param {string} details    Short summary string shown in history
 */
function trackScan(type, riskLevel, details) {
  // Total scans always increments
  dsIncrement(DS_KEYS.totalScans);

  // Type-specific counters
  const rl = (riskLevel || '').toLowerCase();
  if (type === 'image' && rl === 'fake') {
    dsIncrement(DS_KEYS.deepfakes);
  }
  if (type === 'text' && (rl === 'high' || rl === 'medium')) {
    dsIncrement(DS_KEYS.privacyRisks);
  }
  if (type === 'url' && (rl === 'dangerous' || rl === 'caution')) {
    dsIncrement(DS_KEYS.unsafeUrls);
  }

  // Append to history (front)
  const history = getScanHistory();
  history.unshift({ type, riskLevel: rl, details, timestamp: Date.now() });
  if (history.length > 10) history.length = 10;
  localStorage.setItem(DS_KEYS.scanHistory, JSON.stringify(history));
}

/* ──────────────────────────────────────────
   2. Animated Counter
   ────────────────────────────────────────── */
/**
 * Animate a DOM element counting from 0 to target value.
 * @param {HTMLElement} el
 * @param {number} target
 * @param {number} [duration=1200]
 */
function animateCounter(el, target, duration = 1200) {
  if (!el) return;
  const start = performance.now();
  function step(now) {
    const progress = Math.min((now - start) / duration, 1);
    // Ease-out cubic
    const ease = 1 - Math.pow(1 - progress, 3);
    el.textContent = Math.round(ease * target).toLocaleString();
    if (progress < 1) requestAnimationFrame(step);
    else el.textContent = target.toLocaleString();
  }
  requestAnimationFrame(step);
}

/* ──────────────────────────────────────────
   3. Particle Canvas
   ────────────────────────────────────────── */
function initParticles() {
  const canvas = document.getElementById('ds-particle-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  let W, H, particles = [];
  const COUNT = 55;

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  function Particle() {
    this.reset();
  }
  Particle.prototype.reset = function() {
    this.x  = Math.random() * W;
    this.y  = Math.random() * H;
    this.r  = Math.random() * 1.2 + 0.3;
    this.vx = (Math.random() - 0.5) * 0.25;
    this.vy = (Math.random() - 0.5) * 0.25;
    this.alpha = Math.random() * 0.5 + 0.15;
    this.color = Math.random() > 0.65 ? '#00D4FF' : '#7C3AED';
  };
  Particle.prototype.update = function() {
    this.x += this.vx;
    this.y += this.vy;
    if (this.x < -5 || this.x > W+5 || this.y < -5 || this.y > H+5) this.reset();
  };

  for (let i = 0; i < COUNT; i++) particles.push(new Particle());

  const LINK_DIST = 120;

  function draw() {
    ctx.clearRect(0, 0, W, H);
    particles.forEach(p => p.update());

    // Draw links
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist < LINK_DIST) {
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.strokeStyle = `rgba(0, 212, 255, ${(1 - dist / LINK_DIST) * 0.12})`;
          ctx.lineWidth = 0.5;
          ctx.stroke();
        }
      }
    }

    // Draw particles
    particles.forEach(p => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.color + Math.round(p.alpha * 255).toString(16).padStart(2, '0');
      ctx.fill();
    });

    requestAnimationFrame(draw);
  }
  draw();
}

/* ──────────────────────────────────────────
   4. Sidebar Toggle
   ────────────────────────────────────────── */
function initSidebar() {
  const sidebar     = document.getElementById('ds-sidebar');
  const mainWrapper = document.getElementById('ds-main-wrapper');
  const toggleBtn   = document.getElementById('ds-sidebar-toggle');
  const menuBtn     = document.getElementById('ds-menu-btn');
  const overlay     = document.getElementById('ds-sidebar-overlay');

  if (!sidebar) return;

  // Restore collapse state
  const isCollapsed = localStorage.getItem('ds_sidebar_collapsed') === 'true';
  if (isCollapsed) {
    sidebar.classList.add('collapsed');
    if (mainWrapper) mainWrapper.classList.add('sidebar-collapsed');
  }

  function toggleCollapse() {
    sidebar.classList.toggle('collapsed');
    if (mainWrapper) mainWrapper.classList.toggle('sidebar-collapsed');
    localStorage.setItem('ds_sidebar_collapsed', sidebar.classList.contains('collapsed'));
  }

  if (toggleBtn) toggleBtn.addEventListener('click', toggleCollapse);

  // Mobile open/close
  function openMobile() {
    sidebar.classList.add('mobile-open');
    if (overlay) overlay.classList.add('visible');
    document.body.style.overflow = 'hidden';
  }
  function closeMobile() {
    sidebar.classList.remove('mobile-open');
    if (overlay) overlay.classList.remove('visible');
    document.body.style.overflow = '';
  }
  if (menuBtn)  menuBtn.addEventListener('click', openMobile);
  if (overlay)  overlay.addEventListener('click', closeMobile);

  // Active nav link
  const path = window.location.pathname;
  document.querySelectorAll('.nav-item[data-page]').forEach(link => {
    if (link.dataset.page === path) link.classList.add('active');
  });
}

/* ──────────────────────────────────────────
   5. Dashboard Init
   ────────────────────────────────────────── */
function initDashboard() {
  if (!document.getElementById('ds-dashboard')) return;

  // Populate stat cards
  const stats = getScanStats();
  const statMap = {
    'stat-total-scans':   stats.totalScans,
    'stat-deepfakes':     stats.deepfakes,
    'stat-privacy-risks': stats.privacyRisks,
    'stat-unsafe-urls':   stats.unsafeUrls,
  };
  Object.entries(statMap).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) animateCounter(el, val);
  });

  // Populate scan history
  renderScanHistory();
}

function renderScanHistory() {
  const container = document.getElementById('ds-history-list');
  if (!container) return;

  const history = getScanHistory();

  if (history.length === 0) {
    container.innerHTML = `<div class="history-empty">
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="margin:0 auto 8px;display:block;opacity:.4">
        <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
      </svg>
      No scans recorded yet. Run your first analysis!
    </div>`;
    return;
  }

  const typeLabels = {
    image: '🖼️ Image Scan',
    text: '📄 Text Scan',
    password: '🔑 Password Check',
    url: '🔗 URL Analysis',
  };
  const rlLabel = {
    safe: 'Safe', low: 'Low Risk',
    medium: 'Medium Risk', high: 'High Risk',
    dangerous: 'Dangerous', caution: 'Caution', critical: 'Critical',
    fake: 'Deepfake', real: 'Authentic',
  };

  container.innerHTML = history.map(item => {
    const risk = (item.riskLevel || 'low').toLowerCase();
    const timeAgo = formatTimeAgo(item.timestamp);
    return `
    <div class="history-item">
      <div class="history-indicator ${risk}"></div>
      <div class="history-info">
        <div class="history-type">${typeLabels[item.type] || item.type}</div>
        <div class="history-details">${escapeHtml(item.details || '')}</div>
      </div>
      <div class="history-meta">
        <span class="history-risk-badge ${risk}">${rlLabel[risk] || risk}</span>
        <span class="history-time">${timeAgo}</span>
      </div>
    </div>`;
  }).join('');
}

/* ──────────────────────────────────────────
   6. Helpers
   ────────────────────────────────────────── */
function formatTimeAgo(ts) {
  const diff = (Date.now() - ts) / 1000;
  if (diff < 60)    return 'Just now';
  if (diff < 3600)  return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  return Math.floor(diff / 86400) + 'd ago';
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function getCsrfToken() {
  const meta = document.querySelector('meta[name="csrf-token"]');
  return meta ? meta.getAttribute('content') : '';
}

/* ──────────────────────────────────────────
   7. Boot
   ────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  initParticles();
  initSidebar();
  initDashboard();
});
