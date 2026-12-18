// <lilika-admin>: Caroline's dashboard (bookings, trips and waiting lists, settings).
//
// A Wix custom element cannot call the backend itself, so it talks to the page code
// (public/adminPage.js) with the same pattern as the booking element:
//   in:  attributes   rpc-reply (answer to a request), rpc-ack (request received)
//   out: events       rpc (a request for the backend), contentResize
// The server decides everything (amounts, statuses, who may call): this file only shows and asks.
//
// Editor setup: Add > Embed Code > Custom Element, choose this file, tag name `lilika-admin`,
// element ID `lilikaAdmin`, stretch it to the full width of the page.

const TAG = 'lilika-admin';

// Debug logs (temporary): open the browser console (F12) and look for "[debug admin element]".
// Never logs what a customer typed, nor the content of an answer. Set DEBUG to false to silence them.
const DEBUG = true;
const debug = (...args) => {
  if (DEBUG) {
    console.log('[debug admin element]', ...args);
  }
};
const FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600&family=Raleway:wght@400;500;600;700&display=swap';

const DEFAULT_ERROR = 'Une erreur est survenue. Merci de réessayer.';
const TIMEOUT_ERROR = 'Le serveur met trop de temps à répondre. Merci de réessayer dans un instant.';
const RPC_TIMEOUT_MS = 30000;
// Wix connects the page code's listeners to the element a little after the element starts. A request
// sent before that is lost, so every request is sent again until the page code confirms (rpc-ack) that
// it received it. The page code ignores a request it has already seen, so nothing runs twice.
const RESEND_DELAYS_MS = [300, 700, 1200, 2000];
const MAX_RESENDS = 20;

const STATUSES = [
  ['pending_payment', 'En attente de règlement'],
  ['deposit_paid', 'Acompte reçu'],
  ['paid', 'Réglée'],
  ['cancelled', 'Annulée'],
  ['expired', 'Expirée']
];
const STATUS_CLASS = { pending_payment: 's-wait', deposit_paid: 's-dep', paid: 's-paid', cancelled: 's-off', expired: 's-off' };
const TABS = [
  ['bookings', 'Inscriptions'],
  ['trips', 'Séjours'],
  ['settings', 'Paramètres']
];
const METHOD_FIELD_LABELS = {
  transfer: 'Virement',
  cheque: 'Chèque',
  ancv: 'Chèques-vacances ANCV',
  eusko: 'Eusko',
  cash: 'Espèces'
};

function esc(value) {
  return String(value == null ? '' : value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
}

const eur = (amount) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(amount) || 0);
const plural = (count, one, many) => `${count} ${count > 1 ? many : one}`;
const safeHref = (url) => (typeof url === 'string' && /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : '');

// "204,65" or "204.65" -> 204.65, anything else -> NaN
function parseAmount(text) {
  const clean = String(text || '').trim().replace(/\s/g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : NaN;
}

// Browsers ignore @font-face inside a shadow root, so the fonts are linked once in the page head.
function ensureFonts() {
  if (!document.head || document.querySelector('link[data-lilika-fonts]')) {
    return;
  }
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = FONTS_URL;
  link.setAttribute('data-lilika-fonts', '');
  document.head.appendChild(link);
}

const CSS = `
:host {
  display: block; width: 100%;
  --orange: #DB7414; --orange-dark: #924D0D; --orange-mid: #F0A259; --orange-soft: #FDF3EA;
  --ink: #111; --text: #404040; --muted: #6B6B6B; --line: #E5E5E5; --field: #CFCFCF;
  --green: #3E6B3A; --green-soft: #E5EDE5; --blue: #2B5C8A; --blue-soft: #E6EEF7; --danger: #B3261E; --danger-soft: #FCEDEC;
  --radius: 12px; --shadow: 0 2px 12px rgba(0, 0, 0, 0.08);
  font-family: 'Raleway', system-ui, -apple-system, 'Segoe UI', sans-serif; color: var(--text);
  font-size: 15px; line-height: 1.5; -webkit-font-smoothing: antialiased;
}
*, *::before, *::after { box-sizing: border-box; }
.wrap { max-width: 1180px; margin: 0 auto; padding: 24px 16px 48px; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
[hidden] { display: none !important; }
button, input, select, textarea { font: inherit; }
h2, h3, h4, p { margin: 0; }
h2 { font-family: 'Oswald', 'Arial Narrow', Arial, sans-serif; font-weight: 500; font-size: 30px; line-height: 1.2; color: #000; }
h3 { font-family: 'Oswald', 'Arial Narrow', Arial, sans-serif; font-weight: 500; font-size: 22px; color: #000; }
h4 { font-weight: 700; color: #000; font-size: 15px; margin-bottom: 10px; }
h2:focus, h3:focus { outline: none; }
a { color: var(--orange-dark); }
small { color: var(--muted); }
.sub { color: var(--muted); margin-top: 2px; }

.top { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
.tabs { display: flex; gap: 6px; border-bottom: 2px solid var(--line); margin-bottom: 22px; overflow-x: auto; }
.tab { appearance: none; background: none; border: 0; border-bottom: 3px solid transparent; margin-bottom: -2px; padding: 12px 18px; font-weight: 700; color: var(--muted); cursor: pointer; white-space: nowrap; }
.tab:hover { color: var(--ink); }
.tab[aria-selected=true] { color: var(--ink); border-bottom-color: var(--orange); }
.tab:focus-visible, .btn:focus-visible, .row:focus-visible, .link:focus-visible { outline: 3px solid rgba(219, 116, 20, 0.45); outline-offset: 2px; }

.btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 20px; border: 2px solid var(--orange); border-radius: 4px; background: var(--orange); color: #fff; font-weight: 700; cursor: pointer; text-decoration: none; transition: background 0.15s, border-color 0.15s; }
.btn:hover:not(:disabled) { background: var(--orange-dark); border-color: var(--orange-dark); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn.secondary { background: #fff; color: var(--orange-dark); }
.btn.secondary:hover:not(:disabled) { color: #fff; }
.btn.danger { background: #fff; border-color: var(--danger); color: var(--danger); }
.btn.danger:hover:not(:disabled) { background: var(--danger); border-color: var(--danger); color: #fff; }
.btn.small { min-height: 36px; padding: 6px 14px; font-size: 14px; }
.link { appearance: none; background: none; border: 0; padding: 0; color: var(--orange-dark); font-weight: 700; cursor: pointer; text-decoration: underline; }

.notice { border-radius: 8px; padding: 12px 16px; margin-bottom: 16px; font-weight: 600; }
.notice.error { background: var(--danger-soft); color: var(--danger); }
.notice.ok { background: var(--green-soft); color: var(--green); }
.state { background: #fff; border-radius: var(--radius); box-shadow: var(--shadow); padding: 36px 24px; text-align: center; color: var(--muted); }
.state .btn { margin-top: 14px; }
.spinner { display: inline-block; width: 16px; height: 16px; border: 2px solid rgba(0, 0, 0, 0.15); border-top-color: var(--orange); border-radius: 50%; animation: spin 0.8s linear infinite; vertical-align: -3px; margin-right: 8px; }
@keyframes spin { to { transform: rotate(360deg); } }

.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
.stat { background: #fff; border-radius: var(--radius); box-shadow: var(--shadow); padding: 16px 18px; }
.stat b { display: block; font-family: 'Oswald', sans-serif; font-size: 30px; font-weight: 500; color: var(--orange); line-height: 1.15; }
.stat span { font-weight: 700; color: #000; font-size: 14px; }
.stat small { display: block; font-size: 13px; }

.filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
.filters input, .filters select, .field input, .field select, .field textarea { min-height: 44px; padding: 8px 12px; border: 1px solid var(--field); border-radius: 6px; background: #fff; color: var(--ink); width: 100%; }
.filters select, .filters input { width: auto; max-width: 100%; min-width: 0; }
.filters .grow { flex: 1 1 240px; }
.exports { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 16px; color: var(--muted); font-size: 14px; }

.list { display: grid; gap: 8px; }
.row { appearance: none; width: 100%; text-align: left; background: #fff; border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; cursor: pointer; display: grid; grid-template-columns: 150px minmax(0, 1.4fr) minmax(0, 1.1fr) 150px 190px; gap: 14px; align-items: center; color: var(--text); }
.row:hover { border-color: var(--orange-mid); background: var(--orange-soft); }
.row strong { color: #000; display: block; overflow-wrap: anywhere; }
.row small { display: block; overflow-wrap: anywhere; }
.row .money { text-align: right; }
.badge { display: inline-block; padding: 3px 12px; border-radius: 20px; font-size: 13px; font-weight: 700; white-space: nowrap; }
.s-wait { background: var(--orange-soft); color: var(--orange-dark); }
.s-dep { background: var(--blue-soft); color: var(--blue); }
.s-paid { background: var(--green-soft); color: var(--green); }
.s-off { background: #EEE; color: #555; }

.panel { background: #fff; border-radius: var(--radius); box-shadow: var(--shadow); padding: 24px; margin-bottom: 16px; }
.grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.box { border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
.box + .box { margin-top: 0; }
.kv { display: flex; justify-content: space-between; gap: 16px; padding: 5px 0; border-bottom: 1px dashed var(--line); }
.kv:last-child { border-bottom: 0; }
.kv span:first-child { color: var(--muted); }
.kv span:last-child { text-align: right; color: #000; overflow-wrap: anywhere; }
.kv.total span:last-child { font-weight: 700; }
.back { margin-bottom: 14px; }
.d-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin-bottom: 18px; }
.person { border-top: 1px solid var(--line); padding: 14px 0; }
.person:first-of-type { border-top: 0; padding-top: 4px; }
.person h4 { margin-bottom: 6px; }
.person dl { margin: 0; display: grid; grid-template-columns: 170px minmax(0, 1fr); gap: 3px 14px; }
.person dt { color: var(--muted); }
.person dd { margin: 0; overflow-wrap: anywhere; color: #000; }
.field { display: block; margin-bottom: 12px; }
.field > span { display: block; font-weight: 700; color: #000; margin-bottom: 4px; font-size: 14px; }
.field textarea { min-height: 80px; resize: vertical; }
.field small { display: block; margin-top: 3px; }
.form-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.confirm { background: var(--orange-soft); border: 1px solid var(--orange-mid); border-radius: 10px; padding: 16px 18px; }
.confirm p { margin-bottom: 12px; color: #000; }
.confirm .btns { display: flex; flex-wrap: wrap; gap: 10px; }
.checks { display: flex; flex-wrap: wrap; gap: 8px 22px; margin-bottom: 14px; }
.checks label { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; cursor: pointer; }
.checks input { width: 20px; height: 20px; accent-color: var(--orange); }

.trip { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
.trip + .trip { border-top: 1px solid var(--line); margin-top: 16px; padding-top: 16px; }
.trip .acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.tag { display: inline-block; font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 10px; background: #EEE; color: #555; margin-left: 6px; vertical-align: 2px; }
.waitbox { grid-column: 1 / -1; background: #FAFAFA; border-radius: 8px; padding: 12px 16px; }
.waitbox table { width: 100%; border-collapse: collapse; font-size: 14px; }
.waitbox th, .waitbox td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }

@media (max-width: 900px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .row { grid-template-columns: minmax(0, 1fr) auto; }
  .row .c-trip, .row .c-client, .row .money { grid-column: 1 / -1; text-align: left; }
  .row > :last-child { grid-column: 2; grid-row: 1; text-align: right; }
  .grid2, .form-row, .trip { grid-template-columns: minmax(0, 1fr); }
  .person dl { grid-template-columns: minmax(0, 1fr); }
  .person dt { margin-top: 6px; }
}
@media (max-width: 520px) {
  .wrap { padding: 16px 10px 40px; }
  .filters select, .filters input { width: 100%; flex: 1 1 100%; }
  h2 { font-size: 26px; }
  .panel { padding: 16px; }
  .btn { width: 100%; }
  .btn.small, .tab { width: auto; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; }
}
`;

class LilikaAdmin extends HTMLElement {
  static get observedAttributes() {
    return ['rpc-reply', 'rpc-ack'];
  }

  constructor() {
    super();
    this._root = this.attachShadow({ mode: 'open' });
    this._built = false;
    this._seq = 0;
    this._session = Math.random().toString(36).slice(2, 10);
    this._queue = [];
    this._inflight = null;
    this._started = false;
    this._tab = 'bookings';
    this._bookings = null;
    this._trips = null;
    this._settings = null;
    this._detail = null;
    this._detailId = null;
    this._filters = { status: '', tripId: '', search: '' };
    this._waitlists = {};
    this._confirm = null;
    // What was typed in the payment and cancel forms, kept when Caroline goes back from the confirmation.
    this._draft = {};
    this._busy = false;
    this._loadError = '';
  }

  connectedCallback() {
    debug('connected');
    ensureFonts();
    if (!this._built) {
      this._build();
    }
    this._resumeJob();
    if (!this._started) {
      this._started = true;
      this._loadBookings();
    }
  }

  disconnectedCallback() {
    // Wix can create a first copy of the element and drop it when the page code starts. A copy that
    // is no longer on the page stops asking the page code and stops counting down.
    this._pauseJob();
    if (this._resizer) {
      this._resizer.disconnect();
    }
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (newValue === null) {
      return;
    }
    if (name === 'rpc-reply') {
      this._onReply(newValue);
    } else if (name === 'rpc-ack') {
      this._onAck(newValue);
    }
  }

  // ---------- shell ----------

  _build() {
    this._built = true;
    this._root.innerHTML = `<style>${CSS}</style>
      <div class="wrap" role="region" aria-label="Tableau de bord Lilika">
        <div class="top"><div><h2>Tableau de bord Lilika</h2><p class="sub">Inscriptions, séjours et paramètres.</p></div>
          <button type="button" class="btn secondary small" data-action="refresh">Actualiser</button></div>
        <div class="tabs" role="tablist" aria-label="Sections">${TABS.map(
          ([key, label]) => `<button type="button" class="tab" role="tab" id="tab-${key}" data-action="tab" data-tab="${key}" aria-selected="${key === 'bookings'}">${label}</button>`
        ).join('')}</div>
        <div id="notice" role="status" aria-live="polite"></div>
        <div id="content"></div>
      </div>`;
    this._content = this._root.getElementById('content');
    this._noticeBox = this._root.getElementById('notice');

    this._root.addEventListener('click', (event) => {
      const target = event.target.closest('[data-action]');
      if (target && !target.disabled) {
        this._act(target.dataset.action, target);
      }
    });
    this._root.addEventListener('change', (event) => this._onFilter(event.target));
    this._root.addEventListener('input', (event) => {
      if (event.target.id === 'f-search') {
        clearTimeout(this._searchTimer);
        this._searchTimer = setTimeout(() => this._onFilter(event.target), 200);
      }
    });
    this._root.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.target.closest('[data-submit]');
      if (form) {
        this._act(form.dataset.submit, form);
      }
    });
    this._setupResizeReport();
    this._content.innerHTML = '<div class="state"><span class="spinner"></span>Chargement…</div>';
  }

  // Wix re-measures a custom element only after an attribute is set, so the page code answers
  // this event with a benign attribute. Without it the page grows under the footer.
  _setupResizeReport() {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    let last = 0;
    let frame = 0;
    this._resizer = new ResizeObserver(() => {
      if (frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        const height = Math.round(this._root.querySelector('.wrap').getBoundingClientRect().height);
        if (height > 0 && Math.abs(height - last) >= 1) {
          last = height;
          this.dispatchEvent(new CustomEvent('contentResize', { detail: { height }, bubbles: true, composed: true }));
        }
      });
    });
    this._resizer.observe(this._root.querySelector('.wrap'));
  }

  // ---------- talking to the page code ----------

  _rpc(action, payload, timeout = RPC_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      this._seq += 1;
      this._queue.push({ id: this._seq, action, payload, timeout, resolve, reject });
      this._pump();
    });
  }

  // One request at a time, so two answers can never overwrite each other in the attribute.
  _pump() {
    if (this._inflight || !this._queue.length) {
      return;
    }
    const job = this._queue.shift();
    this._inflight = job;
    job.attempts = 0;
    job.acked = false;
    this._arm(job);
  }

  // Starts the countdown of a request and sends it until the page code confirms it.
  _arm(job) {
    clearTimeout(job.timer);
    clearTimeout(job.resend);
    job.timer = setTimeout(() => {
      if (this._inflight === job) {
        debug('request #' + job.id, job.action, 'TIMED OUT after', job.timeout, 'ms', job.acked ? '(the page code had received it)' : '(the page code NEVER confirmed receiving it: is the page code running and the element ID #lilikaAdmin?)');
        clearTimeout(job.resend);
        this._inflight = null;
        job.reject(Object.assign(new Error(TIMEOUT_ERROR), { timeout: true }));
        this._pump();
      }
    }, job.timeout);
    if (!job.acked) {
      this._sendRpc(job);
      this._scheduleResend(job);
    }
  }

  _pauseJob() {
    const job = this._inflight;
    if (job) {
      clearTimeout(job.timer);
      clearTimeout(job.resend);
      job.paused = true;
    }
  }

  _resumeJob() {
    const job = this._inflight;
    if (job && job.paused) {
      job.paused = false;
      job.attempts = 0;
      this._arm(job);
    }
  }

  _sendRpc(job) {
    debug('sending request #' + job.id, job.action, job.attempts ? '(attempt ' + (job.attempts + 1) + ')' : '');
    this.dispatchEvent(
      new CustomEvent('rpc', {
        detail: { session: this._session, id: job.id, action: job.action, payload: job.payload },
        bubbles: true,
        composed: true
      })
    );
  }

  _scheduleResend(job) {
    const delay = RESEND_DELAYS_MS[Math.min(job.attempts, RESEND_DELAYS_MS.length - 1)];
    job.resend = setTimeout(() => {
      if (this._inflight !== job || job.acked || job.attempts >= MAX_RESENDS) {
        return;
      }
      job.attempts += 1;
      this._sendRpc(job);
      this._scheduleResend(job);
    }, delay);
  }

  _onAck(value) {
    const job = this._inflight;
    if (job && String(job.id) === String(value) && !job.acked) {
      job.acked = true;
      clearTimeout(job.resend);
    }
  }

  _onReply(raw) {
    let reply;
    try {
      reply = JSON.parse(raw);
    } catch (error) {
      return;
    }
    const job = this._inflight;
    if (!job || !reply || reply.id !== job.id) {
      return;
    }
    debug('answer for request #' + job.id, job.action, reply.ok ? 'ok' : 'ERROR: ' + reply.error);
    clearTimeout(job.timer);
    clearTimeout(job.resend);
    this._inflight = null;
    if (reply.ok) {
      job.resolve(reply.data);
    } else {
      job.reject(new Error(reply.error || DEFAULT_ERROR));
    }
    this._pump();
  }

  _errorText(error) {
    return error && typeof error.message === 'string' && error.message ? error.message : DEFAULT_ERROR;
  }

  // ---------- messages ----------

  _say(kind, text) {
    clearTimeout(this._noticeTimer);
    this._noticeBox.innerHTML = text ? `<div class="notice ${kind}">${esc(text)}</div>` : '';
    if (text && kind === 'ok') {
      this._noticeTimer = setTimeout(() => {
        this._noticeBox.innerHTML = '';
      }, 8000);
    }
  }

  // ---------- loading ----------

  async _loadBookings({ quiet = false } = {}) {
    if (!quiet) {
      this._content.innerHTML = '<div class="state"><span class="spinner"></span>Chargement…</div>';
    }
    try {
      const [bookings, trips] = await Promise.all([this._rpc('listBookings', {}), this._rpc('listTrips')]);
      this._bookings = bookings;
      this._trips = trips;
      this._loadError = '';
    } catch (error) {
      this._loadError = this._errorText(error);
    }
    this._renderContent();
  }

  async _loadTrips() {
    try {
      this._trips = await this._rpc('listTrips');
      this._loadError = '';
    } catch (error) {
      this._loadError = this._errorText(error);
    }
    this._renderContent();
  }

  async _loadSettings() {
    this._content.innerHTML = '<div class="state"><span class="spinner"></span>Chargement…</div>';
    try {
      this._settings = await this._rpc('getSettings');
      this._loadError = '';
    } catch (error) {
      this._loadError = this._errorText(error);
    }
    this._renderContent();
  }

  async _openBooking(id) {
    this._detailId = id;
    this._detail = null;
    this._confirm = null;
    this._draft = {};
    this._say('', '');
    this._content.innerHTML = '<div class="state"><span class="spinner"></span>Chargement…</div>';
    try {
      this._detail = await this._rpc('getBooking', { id });
      this._loadError = '';
    } catch (error) {
      this._loadError = this._errorText(error);
    }
    this._renderContent();
    this._focusHeading();
  }

  _focusHeading() {
    const heading = this._content.querySelector('[data-focus]');
    if (heading) {
      heading.focus({ preventScroll: false });
    }
  }

  // ---------- actions ----------

  _act(action, target) {
    switch (action) {
      case 'tab':
        this._switchTab(target.dataset.tab);
        break;
      case 'refresh':
        this._refresh();
        break;
      case 'retry':
        this._refresh();
        break;
      case 'open':
        this._openBooking(target.dataset.id);
        break;
      case 'back':
        this._detailId = null;
        this._detail = null;
        this._confirm = null;
        this._say('', '');
        this._renderContent();
        this._loadBookings({ quiet: true });
        break;
      case 'pay-ask':
        this._askPayment();
        break;
      case 'pay-do':
        this._doPayment();
        break;
      case 'cancel-ask':
        this._askCancel();
        break;
      case 'cancel-do':
        this._doCancel();
        break;
      case 'confirm-back':
        this._confirm = null;
        this._renderActions();
        break;
      case 'export':
        // On the bookings tab the trip is the one chosen in the filter right now.
        this._export(target.dataset.kind, target.dataset.scope === 'filter' ? this._filters.tripId : target.dataset.trip || '', target);
        break;
      case 'waitlist':
        this._toggleWaitlist(target.dataset.trip);
        break;
      case 'trip-bookings':
        this._filters = { status: '', tripId: target.dataset.trip, search: '' };
        this._switchTab('bookings');
        break;
      case 'save-settings':
        this._saveSettings();
        break;
      default:
        break;
    }
  }

  _switchTab(tab) {
    this._tab = tab;
    this._detailId = null;
    this._detail = null;
    this._confirm = null;
    this._say('', '');
    this._root.querySelectorAll('.tab').forEach((button) => button.setAttribute('aria-selected', String(button.dataset.tab === tab)));
    if (tab === 'settings' && !this._settings) {
      this._loadSettings();
    } else if (tab === 'trips') {
      this._loadTrips();
    } else if (tab === 'bookings' && !this._bookings) {
      this._loadBookings();
    } else {
      this._renderContent();
    }
  }

  _refresh() {
    this._say('', '');
    if (this._detailId) {
      this._openBooking(this._detailId);
    } else if (this._tab === 'settings') {
      this._loadSettings();
    } else if (this._tab === 'trips') {
      this._loadTrips();
    } else {
      this._loadBookings();
    }
  }

  _onFilter(target) {
    if (!target || !this._bookings || this._tab !== 'bookings' || this._detailId) {
      return;
    }
    if (target.id === 'f-status') {
      this._filters.status = target.value;
    } else if (target.id === 'f-trip') {
      this._filters.tripId = target.value;
    } else if (target.id === 'f-search') {
      this._filters.search = target.value;
    } else {
      return;
    }
    this._renderResults();
  }

  _askPayment() {
    const typed = this._root.getElementById('pay-amount').value;
    const amount = parseAmount(typed);
    const method = this._root.getElementById('pay-method').value;
    const note = this._root.getElementById('pay-note').value.trim();
    this._draft = { ...this._draft, amount: typed, method, note };
    if (!(amount > 0)) {
      this._say('error', 'Indiquez le montant reçu (par exemple 204,65).');
      return;
    }
    this._say('', '');
    this._confirm = { kind: 'pay', amount, method, note };
    this._renderActions();
  }

  async _doPayment() {
    const { booking } = this._detail;
    const { amount, method, note } = this._confirm;
    await this._run(async () => {
      const result = await this._rpc('recordPayment', { bookingId: booking._id, amount, method, note });
      this._say('ok', result.reopened ? 'Règlement enregistré. La réservation était expirée : elle est réactivée.' : 'Règlement enregistré. Le client reçoit un e-mail de confirmation.');
    });
  }

  _askCancel() {
    const reason = this._root.getElementById('cancel-reason').value.trim();
    this._draft = { ...this._draft, reason };
    this._say('', '');
    this._confirm = { kind: 'cancel', reason };
    this._renderActions();
  }

  async _doCancel() {
    const { booking } = this._detail;
    const { reason } = this._confirm;
    await this._run(async () => {
      await this._rpc('cancelBooking', { bookingId: booking._id, reason });
      this._say('ok', 'Réservation annulée. Les places sont libérées.');
    });
  }

  // Runs a change, then shows the booking again as the server now has it.
  async _run(work) {
    if (this._busy) {
      return;
    }
    this._busy = true;
    this._root.querySelectorAll('#actions button').forEach((button) => {
      button.disabled = true;
    });
    try {
      await work();
      this._confirm = null;
      this._draft = {};
      this._detail = await this._rpc('getBooking', { id: this._detailId });
      this._bookings = null;
    } catch (error) {
      this._say('error', this._errorText(error));
      this._confirm = null;
    } finally {
      this._busy = false;
    }
    this._renderContent();
  }

  async _export(kind, tripId, button) {
    if (this._busy) {
      return;
    }
    this._busy = true;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Préparation…';
    try {
      const file = await this._rpc('exportCsv', { kind, tripId });
      if (!file.count) {
        this._say('error', 'Aucune ligne à exporter pour cette sélection.');
      } else {
        this._download(file.filename, file.csv);
        this._say('ok', `${file.filename} : ${plural(file.count, 'ligne', 'lignes')}.`);
      }
    } catch (error) {
      this._say('error', this._errorText(error));
    } finally {
      this._busy = false;
      button.disabled = false;
      button.textContent = label;
    }
  }

  _download(filename, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    this._root.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async _toggleWaitlist(tripId) {
    if (this._waitlists[tripId] && this._waitlists[tripId] !== 'loading') {
      delete this._waitlists[tripId];
      this._renderContent();
      return;
    }
    this._waitlists[tripId] = 'loading';
    this._renderContent();
    try {
      this._waitlists[tripId] = await this._rpc('listWaitlist', { tripId });
    } catch (error) {
      delete this._waitlists[tripId];
      this._say('error', this._errorText(error));
    }
    this._renderContent();
  }

  async _saveSettings() {
    if (this._busy) {
      return;
    }
    const value = (id) => this._root.getElementById(id).value;
    const values = {
      depositPercent: Number(String(value('s-depositPercent')).replace(',', '.')),
      balanceDaysBefore: Number(value('s-balanceDaysBefore')),
      holdDays: Number(value('s-holdDays')),
      maxParticipantsPerBooking: Number(value('s-maxParticipantsPerBooking')),
      enabledMethods: [...this._root.querySelectorAll('input[name=method]:checked')].map((input) => input.value)
    };
    this._settings.methods.forEach((method) => {
      values[method.instructionsKey] = value(`s-${method.instructionsKey}`);
    });
    this._busy = true;
    const button = this._root.getElementById('saveButton');
    button.disabled = true;
    button.textContent = 'Enregistrement…';
    try {
      this._settings = await this._rpc('saveSettings', values);
      this._say('ok', 'Paramètres enregistrés. Ils s\'appliquent tout de suite à la page de réservation.');
    } catch (error) {
      this._say('error', this._errorText(error));
    } finally {
      this._busy = false;
    }
    this._renderContent();
  }

  // ---------- rendering ----------

  _renderContent() {
    if (this._loadError) {
      this._content.innerHTML = `<div class="state"><p>${esc(this._loadError)}</p><button type="button" class="btn" data-action="retry">Réessayer</button></div>`;
      return;
    }
    if (this._detailId) {
      this._renderDetail();
    } else if (this._tab === 'bookings') {
      this._renderBookings();
    } else if (this._tab === 'trips') {
      this._renderTrips();
    } else {
      this._renderSettings();
    }
  }

  _statusBadge(booking) {
    return `<span class="badge ${STATUS_CLASS[booking.status] || 's-off'}">${esc(booking.statusLabel)}</span>`;
  }

  _renderBookings() {
    if (!this._bookings) {
      this._content.innerHTML = '<div class="state"><span class="spinner"></span>Chargement…</div>';
      return;
    }
    const trips = this._trips || [];
    const tripOptions = ['<option value="">Tous les séjours</option>']
      .concat(trips.map((trip) => `<option value="${esc(trip._id)}"${trip._id === this._filters.tripId ? ' selected' : ''}>${esc(trip.title)} (${esc(trip.dates)})</option>`))
      .join('');
    const statusOptions = ['<option value="">Tous les statuts</option>']
      .concat(STATUSES.map(([value, label]) => `<option value="${value}"${value === this._filters.status ? ' selected' : ''}>${label}</option>`))
      .join('');
    this._content.innerHTML = `<div id="stats" class="stats"></div>
      <div class="filters">
        <label class="visually-hidden" for="f-status">Statut</label><select id="f-status">${statusOptions}</select>
        <label class="visually-hidden" for="f-trip">Séjour</label><select id="f-trip">${tripOptions}</select>
        <label class="visually-hidden" for="f-search">Recherche</label><input id="f-search" class="grow" type="search" placeholder="Rechercher : nom, e-mail, téléphone, référence" value="${esc(this._filters.search)}" autocomplete="off">
      </div>
      <div class="exports"><span>Exporter (CSV) :</span>
        <button type="button" class="btn secondary small" data-action="export" data-kind="bookings" data-scope="filter">Inscriptions</button>
        <button type="button" class="btn secondary small" data-action="export" data-kind="participants" data-scope="filter">Participants</button>
        <button type="button" class="btn secondary small" data-action="export" data-kind="insured" data-scope="filter">Assurés (pour l'assureur)</button>
      </div>
      <div id="results" class="list"></div>`;
    this._renderResults();
  }

  _filtered() {
    const { status, tripId, search } = this._filters;
    const text = search.trim().toLowerCase();
    return (this._bookings || []).filter(
      (booking) =>
        (!status || booking.status === status) &&
        (!tripId || booking.tripId === tripId) &&
        (!text || [booking.reference, booking.leadName, booking.leadEmail, booking.leadPhone].some((field) => String(field || '').toLowerCase().includes(text)))
    );
  }

  _renderResults() {
    const stats = this._root.getElementById('stats');
    const results = this._root.getElementById('results');
    if (!stats || !results) {
      return;
    }
    const ofTrip = (this._bookings || []).filter((booking) => !this._filters.tripId || booking.tripId === this._filters.tripId);
    const group = (status) => ofTrip.filter((booking) => booking.status === status);
    const waiting = group('pending_payment');
    const deposit = group('deposit_paid');
    const sum = (list, read) => list.reduce((total, booking) => total + read(booking), 0);
    stats.innerHTML = `
      <div class="stat"><b>${waiting.length}</b><span>En attente de règlement</span><small>${eur(sum(waiting, (b) => b.dueNow - b.amountPaid))} à recevoir</small></div>
      <div class="stat"><b>${deposit.length}</b><span>Acomptes reçus</span><small>${eur(sum(deposit, (b) => b.balanceDue))} de soldes à recevoir</small></div>
      <div class="stat"><b>${group('paid').length}</b><span>Réglées</span><small>${plural(sum(group('paid'), (b) => b.participantsCount), 'participant', 'participants')}</small></div>
      <div class="stat"><b>${eur(sum(ofTrip, (b) => b.amountPaid))}</b><span>Encaissé</span><small>sur ${plural(ofTrip.length, 'inscription', 'inscriptions')}</small></div>`;

    const rows = this._filtered();
    if (!rows.length) {
      results.innerHTML = `<div class="state">${(this._bookings || []).length ? 'Aucune inscription ne correspond à ces filtres.' : 'Aucune inscription pour le moment.'}</div>`;
      return;
    }
    results.innerHTML = rows
      .map(
        (booking) => `<button type="button" class="row" data-action="open" data-id="${esc(booking._id)}" aria-label="Ouvrir ${esc(booking.reference)}, ${esc(booking.leadName)}">
          <span><strong>${esc(booking.reference)}</strong><small>${esc(booking.createdText)}</small></span>
          <span class="c-trip"><strong>${esc(booking.tripTitle)}</strong><small>${esc(booking.tripDates)}${booking.optionLabel ? ' · ' + esc(booking.optionLabel) : ''} · ${plural(booking.participantsCount, 'personne', 'personnes')}</small></span>
          <span class="c-client"><strong>${esc(booking.leadName)}</strong><small>${esc(booking.leadEmail)}</small></span>
          <span class="money"><strong>${esc(booking.totalText)}</strong><small>Reçu ${esc(booking.amountPaidText)}</small></span>
          <span>${this._statusBadge(booking)}</span></button>`
      )
      .join('');
  }

  // A line "label ... value". A line without a value is left out, but a zero is a value.
  _kv(label, value, extra = '') {
    return value || value === 0 ? `<div class="kv${extra ? ' ' + extra : ''}"><span>${esc(label)}</span><span>${value}</span></div>` : '';
  }

  _renderDetail() {
    if (!this._detail) {
      return;
    }
    const { booking, participants, payments } = this._detail;
    const mail = booking.leadEmail ? `<a href="mailto:${esc(booking.leadEmail)}">${esc(booking.leadEmail)}</a>` : '';
    const phone = booking.leadPhone ? `<a href="tel:${esc(booking.leadPhone.replace(/[^\d+]/g, ''))}">${esc(booking.leadPhone)}</a>` : '';
    const reasons = { hold_expired: 'La place gardée n\'a pas été réglée à temps.', participants_failed: 'Réservation incomplète.' };
    const why = booking.cancelReason ? esc(reasons[booking.cancelReason] || booking.cancelReason) : '';

    this._content.innerHTML = `<button type="button" class="btn secondary small back" data-action="back">← Retour aux inscriptions</button>
      <div class="panel">
        <div class="d-head"><div><h3 tabindex="-1" data-focus>${esc(booking.reference)}</h3>
          <p class="sub">${esc(booking.tripTitle)} · ${esc(booking.tripDates)}${booking.optionLabel ? ' · ' + esc(booking.optionLabel) : ''}</p></div>${this._statusBadge(booking)}</div>
        <div class="grid2">
          <div class="box"><h4>Montants</h4>
            ${this._kv('Séjour', esc(booking.tripTotalText))}
            ${this._kv(booking.insuranceName || 'Assurance', esc(booking.insuranceAmountText))}
            ${this._kv('Total', esc(booking.totalText), 'total')}
            ${this._kv('À régler à l\'inscription', esc(eur(booking.dueNow)))}
            ${this._kv('Déjà reçu', esc(booking.amountPaidText), 'total')}
            ${this._kv('Reste à régler', esc(booking.balanceDueText))}
            ${this._kv('Solde avant le', esc(booking.balanceDueDateText))}
            ${this._kv('Mode', esc(booking.paymentModeLabel))}
            ${this._kv('Moyen choisi', esc(booking.methodLabel))}
            ${booking.status === 'pending_payment' ? this._kv('Place gardée jusqu\'au', esc(booking.holdUntilText)) : ''}</div>
          <div class="box"><h4>Contact principal</h4>
            ${this._kv('Nom', esc(booking.leadName))}
            ${this._kv('E-mail', mail)}
            ${this._kv('Téléphone', phone)}
            ${this._kv('Inscrit le', esc(booking.createdText))}
            ${this._kv('CGV acceptées le', esc(booking.termsAcceptedText))}
            ${this._kv('Remarques', esc(booking.notes))}
            ${why ? this._kv('Motif d\'annulation', why) : ''}</div>
        </div>
      </div>
      <div class="panel"><h4>Règlements reçus</h4>${
        payments.length
          ? payments.map((p) => this._kv(`${p.paidText} · ${p.methodLabel}${p.note ? ' · ' + p.note : ''}`, esc(p.amountText))).join('')
          : '<p class="sub">Aucun règlement enregistré.</p>'
      }</div>
      <div class="panel" id="actions"></div>
      <div class="panel"><h4>Participants (${participants.length})</h4>${participants.map((person) => this._renderPerson(person)).join('')}</div>`;
    this._renderActions();
  }

  _renderPerson(person) {
    const line = (label, value) => (value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '');
    return `<div class="person"><h4>${esc(person.firstName)} ${esc(person.lastName)}${person.isLead ? ' <span class="tag">Contact principal</span>' : ''}</h4><dl>
      ${line('E-mail', person.email)}${line('Téléphone', person.phone)}${line('Date de naissance', person.birthDateText)}${line('Lieu de naissance', person.birthPlace)}
      ${line('Adresse', person.address)}${line('Personne à prévenir', [person.emergencyName, person.emergencyPhone].filter(Boolean).join(' · '))}${line('Remarques', person.notes)}</dl></div>`;
  }

  // The payment and cancel forms. Both ask once more before anything is saved.
  _renderActions() {
    const box = this._root.getElementById('actions');
    if (!box || !this._detail) {
      return;
    }
    const { booking, methods } = this._detail;
    const confirm = this._confirm;
    if (confirm && confirm.kind === 'pay') {
      const label = (methods.find((m) => m.value === confirm.method) || {}).label || confirm.method;
      box.innerHTML = `<h4>Règlement reçu</h4><div class="confirm"><p>Enregistrer <strong>${esc(eur(confirm.amount))}</strong> reçus par <strong>${esc(label)}</strong> pour ${esc(booking.reference)} ? Le client reçoit un e-mail de confirmation et cette action ne peut pas être annulée.</p>
        <div class="btns"><button type="button" class="btn" data-action="pay-do">Oui, enregistrer le règlement</button><button type="button" class="btn secondary" data-action="confirm-back">Modifier</button></div></div>`;
      return;
    }
    if (confirm && confirm.kind === 'cancel') {
      box.innerHTML = `<h4>Annuler la réservation</h4><div class="confirm"><p>Annuler ${esc(booking.reference)} ? Les places sont libérées et la liste d'attente est prévenue. Le client n'est pas prévenu par e-mail : pensez à le contacter.</p>
        <div class="btns"><button type="button" class="btn danger" data-action="cancel-do">Oui, annuler la réservation</button><button type="button" class="btn secondary" data-action="confirm-back">Retour</button></div></div>`;
      return;
    }

    let html = '';
    const draft = this._draft || {};
    if (booking.canReceivePayment) {
      const proposed = draft.amount !== undefined ? draft.amount : booking.amountToReceive > 0 ? String(booking.amountToReceive).replace('.', ',') : '';
      const chosenMethod = draft.method || booking.paymentMethod;
      html += `<h4>Règlement reçu</h4>
        ${booking.status === 'expired' ? '<p class="sub" style="margin-bottom:12px">Cette réservation a expiré. Un règlement la réactive si les places sont encore libres.</p>' : ''}
        <form data-submit="pay-ask" novalidate><div class="form-row">
          <label class="field"><span>Montant reçu (€)</span><input id="pay-amount" inputmode="decimal" autocomplete="off" value="${esc(proposed)}"><small>${booking.amountToReceive > 0 ? 'Proposé : ' + esc(booking.amountToReceiveText) : ''}</small></label>
          <label class="field"><span>Moyen de règlement</span><select id="pay-method">${methods
            .map((m) => `<option value="${esc(m.value)}"${m.value === chosenMethod ? ' selected' : ''}>${esc(m.label)}</option>`)
            .join('')}</select></label>
          <label class="field"><span>Note (facultatif)</span><input id="pay-note" autocomplete="off" maxlength="200" value="${esc(draft.note || '')}" placeholder="n° de chèque, date du virement"></label></div>
        <button type="submit" class="btn">Enregistrer le règlement</button></form>`;
    } else if (booking.status === 'paid') {
      html += '<h4>Règlement</h4><p class="sub">Cette réservation est entièrement réglée.</p>';
    } else if (booking.status === 'cancelled') {
      html += '<h4>Réservation annulée</h4><p class="sub">Aucun règlement ne peut plus être enregistré.</p>';
    }
    if (booking.status !== 'cancelled') {
      html += `<hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
        <h4>Annuler la réservation</h4>
        <form data-submit="cancel-ask" novalidate><label class="field"><span>Motif (facultatif)</span><input id="cancel-reason" autocomplete="off" maxlength="200" value="${esc(draft.reason || '')}" placeholder="demande du client, doublon"></label>
        <button type="submit" class="btn danger">Annuler cette réservation</button></form>`;
    }
    box.innerHTML = html;
  }

  _renderTrips() {
    const trips = this._trips || [];
    if (!trips.length) {
      this._content.innerHTML = '<div class="state">Aucun séjour.</div>';
      return;
    }
    this._content.innerHTML = `<div class="panel">${trips
      .map((trip) => {
        const open = this._waitlists[trip._id];
        const waitingRows = Array.isArray(open) ? open : null;
        return `<div class="trip">
          <div><h4>${esc(trip.title)}${trip.published ? '' : '<span class="tag">Masqué</span>'}${trip.isPast ? '<span class="tag">Passé</span>' : ''}</h4><p class="sub">${esc(trip.dates)}</p>
            <div class="acts">
              <button type="button" class="btn secondary small" data-action="trip-bookings" data-trip="${esc(trip._id)}">Voir les inscriptions</button>
              <button type="button" class="btn secondary small" data-action="export" data-kind="participants" data-trip="${esc(trip._id)}">Participants (CSV)</button>
              <button type="button" class="btn secondary small" data-action="export" data-kind="insured" data-trip="${esc(trip._id)}">Assurés (CSV)</button></div></div>
          <div><h4>Places</h4>
            ${this._kv('Libres', `<strong>${trip.placesLeft}</strong> sur ${trip.totalPlaces}`)}
            ${this._kv('Réservées en ligne', trip.bookedPlaces)}
            ${this._kv('Prises hors site', trip.manualPlaces)}</div>
          <div><h4>Inscriptions</h4>
            ${this._kv('En attente de règlement', trip.pending)}
            ${this._kv('Acompte reçu', trip.depositPaid)}
            ${this._kv('Réglées', trip.paid)}
            ${this._kv('Liste d\'attente', `<button type="button" class="link" data-action="waitlist" data-trip="${esc(trip._id)}" aria-expanded="${Boolean(open)}">${trip.waitlist} ${trip.waitlistNotified ? '(' + trip.waitlistNotified + ' prévenue' + (trip.waitlistNotified > 1 ? 's' : '') + ')' : ''}</button>`)}</div>
          ${open === 'loading' ? '<div class="waitbox"><span class="spinner"></span>Chargement…</div>' : ''}
          ${waitingRows ? `<div class="waitbox">${
            waitingRows.length
              ? `<table><thead><tr><th>Nom</th><th>E-mail</th><th>Téléphone</th><th>Depuis le</th><th>Prévenue le</th></tr></thead><tbody>${waitingRows
                  .map((row) => `<tr><td>${esc(row.name)}</td><td>${esc(row.email)}</td><td>${esc(row.phone)}</td><td>${esc(row.sinceText)}</td><td>${esc(row.notifiedText)}</td></tr>`)
                  .join('')}</tbody></table>`
              : 'Personne sur la liste d\'attente.'
          }</div>` : ''}
        </div>`;
      })
      .join('')}</div>`;
  }

  _renderSettings() {
    const { values, methods, ribUrl } = this._settings;
    const number = (key, label, hint, min, max, step = 1) =>
      `<label class="field"><span>${esc(label)}</span><input id="s-${key}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${esc(values[key])}"><small>${esc(hint)}</small></label>`;
    this._content.innerHTML = `<div class="panel"><h3 style="margin-bottom:16px">Paramètres</h3>
      <form data-submit="save-settings" novalidate>
        <div class="form-row" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          ${number('depositPercent', 'Acompte (%)', 'Part payée à l\'inscription', 1, 100, 'any')}
          ${number('balanceDaysBefore', 'Solde (jours avant le départ)', 'Date limite du solde', 0, 365)}
          ${number('holdDays', 'Place gardée (jours)', 'Pour un règlement hors ligne', 1, 60)}
          ${number('maxParticipantsPerBooking', 'Participants par réservation', 'Maximum', 1, 50)}</div>
        <h4 style="margin-top:8px">Moyens de règlement proposés</h4>
        <div class="checks">${methods
          .map((m) => `<label><input type="checkbox" name="method" value="${esc(m.value)}"${values.enabledMethods.includes(m.value) ? ' checked' : ''}>${esc(METHOD_FIELD_LABELS[m.value] || m.label)}</label>`)
          .join('')}</div>
        <h4>Informations de règlement montrées au client</h4>
        <p class="sub" style="margin-bottom:12px">Ce texte apparaît sur la page de réservation et dans l'e-mail. Laissez vide pour afficher « Lilika vous communique très prochainement les informations de règlement ».</p>
        ${methods
          .map(
            (m) => `<label class="field"><span>${esc(METHOD_FIELD_LABELS[m.value] || m.label)}</span><textarea id="s-${esc(m.instructionsKey)}" maxlength="1000">${esc(values[m.instructionsKey] || '')}</textarea>${
              m.value === 'transfer' ? `<small>${safeHref(ribUrl) ? `RIB à télécharger : <a href="${esc(safeHref(ribUrl))}" target="_blank" rel="noopener">voir le fichier</a>` : 'Le RIB (PDF) s\'ajoute dans le champ « ribPdf » des paramètres du site.'}</small>` : ''
            }</label>`
          )
          .join('')}
        <button type="submit" class="btn" id="saveButton">Enregistrer les paramètres</button>
      </form></div>`;
  }
}

if (!customElements.get(TAG)) {
  customElements.define(TAG, LilikaAdmin);
  debug('file loaded, <' + TAG + '> registered');
} else {
  debug('file loaded, but <' + TAG + '> was already registered');
}
