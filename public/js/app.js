// ── API helper ──────────────────────────────────────
const API = {
  async request(method, url, data) {
    const opts = {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include'
    };
    if (data) opts.body = JSON.stringify(data);
    const res = await fetch(url, opts);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Request failed');
    return json;
  },
  get: (url) => API.request('GET', url),
  post: (url, data) => API.request('POST', url, data),
  put: (url, data) => API.request('PUT', url, data),
  del: (url) => API.request('DELETE', url)
};

// ── Auth ─────────────────────────────────────────────
const Auth = {
  user: null,
  async init() {
    try {
      const res = await API.get('/api/auth/me');
      this.user = res.user;
      return this.user;
    } catch { return null; }
  },
  async logout() {
    await API.post('/api/auth/logout');
    window.location.href = '/login';
  },
  require(role) {
    if (!this.user) { window.location.href = '/login'; return false; }
    if (role === 'admin' && this.user.role !== 'admin') { window.location.href = '/dashboard'; return false; }
    return true;
  }
};

// ── Toast ────────────────────────────────────────────
let toastTimer;
function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = `show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.className = '', 3500);
}

// ── Navbar render ────────────────────────────────────
async function initNav() {
  const user = await Auth.init();
  const nav = document.getElementById('nav-actions');
  if (!nav) return;

  if (user) {
    const isAdmin = user.role === 'admin';
    nav.innerHTML = `
      <a href="/dashboard">Queues</a>
      ${isAdmin ? '<a href="/admin" class="btn-nav" style="background:rgba(124,107,255,0.15);color:var(--accent2);border:1px solid rgba(124,107,255,0.25)">Admin</a>' : ''}
      <a href="/history">My Tokens</a>
      <span style="color:var(--muted);font-size:13px;padding:0 4px">${user.name.split(' ')[0]}</span>
      <button onclick="Auth.logout()" class="btn-nav">Sign out</button>
    `;
  } else {
    nav.innerHTML = `
      <a href="/login">Sign in</a>
      <a href="/register" class="btn-nav">Get Started</a>
    `;
  }
}

// ── Category helper ──────────────────────────────────
const CATEGORY_ICONS = { hospital: '🏥', bank: '🏦', food: '🍔', general: '🏢', government: '🏛️' };
const CATEGORY_NAMES = { hospital: 'Hospital', bank: 'Bank', food: 'Food Court', general: 'General', government: 'Government' };

function getCategoryIcon(cat) { return CATEGORY_ICONS[cat] || '🏢'; }

// ── Status badge ─────────────────────────────────────
function statusBadge(status) {
  const map = {
    waiting: ['badge-amber', '⏳ Waiting'],
    called: ['badge-blue', '📢 Called'],
    served: ['badge-green', '✅ Served'],
    cancelled: ['badge-red', '✖ Cancelled'],
    open: ['badge-green', '● Open'],
    closed: ['badge-red', '● Closed'],
    paused: ['badge-amber', '● Paused'],
    active: ['badge-green', '● Active'],
    inactive: ['badge-red', '● Inactive']
  };
  const [cls, label] = map[status] || ['badge-blue', status];
  return `<span class="badge ${cls}">${label}</span>`;
}

// ── Time format ──────────────────────────────────────
function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(dateStr).toLocaleDateString();
}

// ── Init on every page ──────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  initNav();
  // Add toast container if not present
  if (!document.getElementById('toast')) {
    const t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
});
