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
// How many bookings one page of the list shows (the first number is also the smallest list that gets a pager).
const PAGE_SIZES = [10, 20, 50, 100];
const DEFAULT_PAGE_SIZE = 20;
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

const safeHref = (url) => (typeof url === 'string' && /^https?:\/\/\S+$/i.test(url.trim()) ? url.trim() : '');

// ---------- languages ----------
// The dashboard speaks French (Caroline) and English (the FR / EN switch at the top). The French text in
// the code is the key: this._t('Actualiser') is "Actualiser" in French and "Refresh" in English, and
// {name} marks a value that the code puts in. Dates and amounts are written here from the plain values the
// server sends, in the chosen language. Customer data (names, trip titles, notes) is shown as it is.
// A text without an English entry would stay French: the browser test checks that none is missing.
const LANG_KEY = 'lilika-admin-lang';
const LANGS = ['fr', 'en'];
const MONTHS = {
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
};

const EN = {
  // header and tabs
  'Tableau de bord Lilika': 'Lilika dashboard',
  'Inscriptions, séjours et paramètres.': 'Bookings, trips and settings.',
  'Actualiser': 'Refresh',
  'Langue': 'Language',
  'Sections': 'Sections',
  'Inscriptions': 'Bookings',
  'Séjours': 'Trips',
  'Paramètres': 'Settings',
  'Chargement…': 'Loading…',
  'Réessayer': 'Try again',
  'Une erreur est survenue. Merci de réessayer.': 'Something went wrong. Please try again.',
  'Le serveur met trop de temps à répondre. Merci de réessayer dans un instant.': 'The server is taking too long to answer. Please try again in a moment.',

  // statuses and payment methods
  'En attente de règlement': 'Awaiting payment',
  'Acompte reçu': 'Deposit received',
  'Réglée': 'Paid',
  'Annulée': 'Cancelled',
  'Expirée': 'Expired',
  'Virement': 'Bank transfer',
  'Chèque': 'Cheque',
  'Chèques-vacances ANCV': 'ANCV holiday vouchers',
  'Eusko': 'Eusko',
  'Espèces': 'Cash',
  'Paiement intégral': 'Full payment',
  'Acompte puis solde': 'Deposit then balance',

  // bookings list
  'Tous les séjours': 'All trips',
  'Tous les statuts': 'All statuses',
  'Statut': 'Status',
  'Séjour': 'Trip',
  'Recherche': 'Search',
  'Rechercher : nom, e-mail, téléphone, référence': 'Search: name, e-mail, phone, reference',
  'Exporter (CSV) :': 'Export (CSV):',
  'Participants': 'Participants',
  "Assurés (pour l'assureur)": 'Insured (for the insurer)',
  'Acomptes reçus': 'Deposits received',
  'Réglées': 'Paid',
  'Encaissé': 'Collected',
  '{amount} à recevoir': '{amount} to receive',
  '{amount} de soldes à recevoir': '{amount} of balances to receive',
  'sur {count}': 'from {count}',
  'participant': 'participant',
  'participants': 'participants',
  'inscription': 'booking',
  'inscriptions': 'bookings',
  'personne': 'person',
  'personnes': 'people',
  'ligne': 'line',
  'lignes': 'lines',
  'Aucune inscription ne correspond à ces filtres.': 'No booking matches these filters.',
  'Aucune inscription pour le moment.': 'No booking yet.',
  'Ouvrir {reference}, {name}': 'Open {reference}, {name}',
  'Reçu {amount}': 'Received {amount}',
  'Inscriptions {from} à {to} sur {total}': 'Bookings {from} to {to} of {total}',
  'Par page :': 'Per page:',
  'Pagination': 'Pagination',
  'Précédent': 'Previous',
  'Suivant': 'Next',
  'Page {page}': 'Page {page}',
  'Page {page} sur {pages}': 'Page {page} of {pages}',

  // one booking
  '← Retour aux inscriptions': '← Back to bookings',
  'Montants': 'Amounts',
  'Assurance': 'Insurance',
  'Total': 'Total',
  "À régler à l'inscription": 'Due at booking',
  'Déjà reçu': 'Already received',
  'Reste à régler': 'Balance to pay',
  'Solde avant le': 'Balance due by',
  'Mode': 'Payment plan',
  'Moyen choisi': 'Method chosen',
  "Place gardée jusqu'au": 'Place held until',
  'Contact principal': 'Main contact',
  'Nom': 'Name',
  'E-mail': 'E-mail',
  'Téléphone': 'Phone',
  'Inscrit le': 'Booked on',
  'CGV acceptées le': 'Terms accepted on',
  'Remarques': 'Remarks',
  "Motif d'annulation": 'Cancellation reason',
  "La place gardée n'a pas été réglée à temps.": 'The held place was not paid in time.',
  'Réservation incomplète.': 'Incomplete booking.',
  'Règlements reçus': 'Payments received',
  'Aucun règlement enregistré.': 'No payment recorded.',
  'Participants ({count})': 'Participants ({count})',
  'Date de naissance': 'Date of birth',
  'Lieu de naissance': 'Place of birth',
  'Adresse': 'Address',
  'Personne à prévenir': 'Emergency contact',

  // payment and cancel forms
  'Règlement reçu': 'Payment received',
  'Règlement': 'Payment',
  'Cette réservation a expiré. Un règlement la réactive si les places sont encore libres.': 'This booking has expired. A payment makes it active again if the places are still free.',
  'Montant reçu (€)': 'Amount received (€)',
  'Proposé : {amount}': 'Suggested: {amount}',
  'Moyen de règlement': 'Payment method',
  'Note (facultatif)': 'Note (optional)',
  'n° de chèque, date du virement': 'cheque number, transfer date',
  'Enregistrer le règlement': 'Record the payment',
  'Cette réservation est entièrement réglée.': 'This booking is fully paid.',
  'Réservation annulée': 'Booking cancelled',
  'Aucun règlement ne peut plus être enregistré.': 'No more payments can be recorded.',
  'Annuler la réservation': 'Cancel the booking',
  'Motif (facultatif)': 'Reason (optional)',
  'demande du client, doublon': 'customer request, duplicate',
  'Annuler cette réservation': 'Cancel this booking',
  'Enregistrer {amount} reçus par {method} pour {reference} ? Le client reçoit un e-mail de confirmation et cette action ne peut pas être annulée.': 'Record {amount} received by {method} for {reference}? The customer receives a confirmation e-mail and this cannot be undone.',
  'Oui, enregistrer le règlement': 'Yes, record the payment',
  'Modifier': 'Change',
  'Retour': 'Back',
  "Annuler {reference} ? Les places sont libérées et la liste d'attente est prévenue. Le client n'est pas prévenu par e-mail : pensez à le contacter.": 'Cancel {reference}? The places are freed and the waiting list is notified. The customer is not told by e-mail: remember to contact them.',
  'Oui, annuler la réservation': 'Yes, cancel the booking',
  'Indiquez le montant reçu (par exemple 204,65).': 'Enter the amount received (for example 204.65).',
  'Règlement enregistré. La réservation était expirée : elle est réactivée.': 'Payment recorded. The booking had expired: it is active again.',
  'Règlement enregistré. Le client reçoit un e-mail de confirmation.': 'Payment recorded. The customer receives a confirmation e-mail.',
  'Réservation annulée. Les places sont libérées.': 'Booking cancelled. The places are freed.',

  // exports
  'Préparation…': 'Preparing…',
  'Aucune ligne à exporter pour cette sélection.': 'Nothing to export for this selection.',
  '{filename} : {count}.': '{filename}: {count}.',

  // trips
  'Aucun séjour.': 'No trips.',
  'Masqué': 'Hidden',
  'Passé': 'Past',
  'Voir les inscriptions': 'View bookings',
  'Participants (CSV)': 'Participants (CSV)',
  'Assurés (CSV)': 'Insured (CSV)',
  'Places': 'Places',
  'Libres': 'Free',
  '{left} sur {total}': '{left} of {total}',
  'Réservées en ligne': 'Booked online',
  'Prises hors site': 'Taken offline',
  "Liste d'attente": 'Waiting list',
  'prévenue': 'notified',
  'prévenues': 'notified',
  'Depuis le': 'Since',
  'Prévenue le': 'Notified on',
  "Personne sur la liste d'attente.": 'Nobody on the waiting list.',

  // settings
  'Acompte (%)': 'Deposit (%)',
  "Part payée à l'inscription": 'Share paid at booking',
  'Solde (jours avant le départ)': 'Balance (days before departure)',
  'Date limite du solde': 'Balance deadline',
  'Place gardée (jours)': 'Place held (days)',
  'Pour un règlement hors ligne': 'For an offline payment',
  'Participants par réservation': 'Participants per booking',
  'Maximum': 'Maximum',
  'Moyens de règlement proposés': 'Payment methods offered',
  'Informations de règlement montrées au client': 'Payment information shown to the customer',
  "Ce texte apparaît sur la page de réservation et dans l'e-mail. Laissez vide pour afficher « Lilika vous communique très prochainement les informations de règlement ».": 'This text appears on the booking page and in the e-mail. Leave it empty to show the French message "Lilika vous communique très prochainement les informations de règlement" (Lilika will send the payment details very soon).',
  'RIB à télécharger : {link}': 'Bank details (RIB) to download: {link}',
  'voir le fichier': 'see the file',
  "Le RIB (PDF) s'ajoute dans le champ « ribPdf » des paramètres du site.": 'The RIB (PDF) is added in the "ribPdf" field of the site settings.',
  'Enregistrer les paramètres': 'Save settings',
  'Enregistrement…': 'Saving…',
  "Paramètres enregistrés. Ils s'appliquent tout de suite à la page de réservation.": 'Settings saved. They apply to the booking page right away.',

  // messages that come from the server (French there), shown in English here
  'Réservation introuvable.': 'Booking not found.',
  'Séjour introuvable.': 'Trip not found.',
  'Merci de choisir le mode de règlement.': 'Please choose the payment method.',
  'Merci de saisir un montant supérieur à 0.': 'Please enter an amount above 0.',
  'Cette réservation est déjà réglée en totalité.': 'This booking is already fully paid.',
  "Cette réservation est annulée : elle n'attend plus de règlement.": 'This booking is cancelled: it no longer waits for a payment.',
  'Cette réservation est déjà annulée.': 'This booking is already cancelled.',
  'Le délai de cette réservation est dépassé et il ne reste pas assez de places : le règlement reçu doit être remboursé.': 'The time limit of this booking has passed and there are not enough places left: the payment received must be refunded.',
  'Export inconnu.': 'Unknown export.',
  'Acompte : un pourcentage entre 1 et 100.': 'Deposit: a percentage between 1 and 100.',
  'Moyen de règlement inconnu.': 'Unknown payment method.',
  'Gardez au moins un moyen de règlement.': 'Keep at least one payment method.',
  'Les informations de règlement sont limitées à 1000 caractères.': 'The payment information is limited to 1000 characters.'
};

// Server messages that carry a number or a name: [pattern, how to write it in English].
const EN_ERRORS = [
  [/^Le montant dépasse ce qu'il reste à régler \((.+) €\)\.$/, (m) => `The amount is more than what is left to pay (€${m[1].replace(',', '.')}).`],
  [/^(.+) : un nombre entier entre (\d+) et (\d+)\.$/, (m, translate) => `${translate(m[1])}: a whole number between ${m[2]} and ${m[3]}.`]
];

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

// A text in the chosen language, with its {name} values filled in. French is the text of the code itself.
function translate(lang, key, values) {
  const text = lang === 'en' && hasOwn(EN, key) ? EN[key] : key;
  return values ? text.replace(/\{(\w+)\}/g, (whole, name) => (hasOwn(values, name) ? values[name] : whole)) : text;
}

// A message the server sent (it writes French): the English one when there is one, else as it came.
function serverText(lang, message) {
  const text = String(message || '');
  if (lang !== 'en') {
    return text;
  }
  if (hasOwn(EN, text)) {
    return EN[text];
  }
  for (const [pattern, write] of EN_ERRORS) {
    const found = pattern.exec(text);
    if (found) {
      return write(found, (label) => translate(lang, label));
    }
  }
  return text;
}

// "2027-03-07" is that day, an ISO moment is read in UTC like on the server, so 5 February stays 5 February.
function asDate(value) {
  if (!value) {
    return null;
  }
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = day ? new Date(Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

// "5 février 2027" / "5 February 2027"
function longDate(lang, value) {
  const date = asDate(value);
  return date ? `${date.getUTCDate()} ${MONTHS[lang][date.getUTCMonth()]} ${date.getUTCFullYear()}` : '';
}

// "Du 15 au 17 janvier 2027", "Du 30 janvier au 2 février 2027", "Le 12 décembre 2026"
// "15 to 17 January 2027", "30 January to 2 February 2027", "On 12 December 2026"
function dateRange(lang, startValue, endValue) {
  const start = asDate(startValue);
  const end = asDate(endValue || startValue);
  if (!start || !end) {
    return '';
  }
  const sameDay = start.getTime() === end.getTime();
  if (sameDay) {
    return `${lang === 'en' ? 'On' : 'Le'} ${longDate(lang, end)}`;
  }
  const sameMonth = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
  // French keeps the server's wording. English adds the first year when the trip crosses New Year.
  const crossesYear = start.getUTCFullYear() !== end.getUTCFullYear();
  const from = sameMonth ? `${start.getUTCDate()}` : lang === 'en' && crossesYear ? longDate(lang, start) : `${start.getUTCDate()} ${MONTHS[lang][start.getUTCMonth()]}`;
  return lang === 'en' ? `${from} to ${longDate(lang, end)}` : `Du ${from} au ${longDate(lang, end)}`;
}

// 290 -> "290 €" / "€290", 2600 -> "2 600 €" / "€2,600", 24.65 -> "24,65 €" / "€24.65"
function money(lang, amount) {
  const value = Number(amount) || 0;
  const whole = Math.abs(value - Math.round(value)) < 0.001;
  const [integer, decimals] = (whole ? String(Math.round(Math.abs(value))) : Math.abs(value).toFixed(2)).split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'en' ? ',' : '\u202F');
  const number = decimals ? `${grouped}${lang === 'en' ? '.' : ','}${decimals}` : grouped;
  const sign = value < 0 && Number(number.replace(/\D/g, '')) !== 0 ? '-' : '';
  return lang === 'en' ? `${sign}€${number}` : `${sign}${number}\u00A0€`;
}

// French says "0 participant, 1 participant, 2 participants"; English says "0 participants, 1 participant".
const isMany = (lang, count) => (lang === 'en' ? count !== 1 : count > 1);

// The page buttons to show: all of them up to 7 pages, else the first, the last and the neighbours of
// the current page, with "…" where pages are left out (never for a single page: that one is shown).
function pageNumbers(page, pages) {
  if (pages <= 7) {
    return Array.from({ length: pages }, (unused, index) => index + 1);
  }
  const wanted = [...new Set([1, page - 1, page, page + 1, pages])].filter((number) => number >= 1 && number <= pages).sort((a, b) => a - b);
  const shown = [];
  wanted.forEach((number, index) => {
    const before = wanted[index - 1];
    if (before !== undefined && number - before === 2) {
      shown.push(before + 1);
    } else if (before !== undefined && number - before > 2) {
      shown.push('…');
    }
    shown.push(number);
  });
  return shown;
}

function readLanguage() {
  try {
    const saved = window.localStorage.getItem(LANG_KEY);
    if (LANGS.includes(saved)) {
      return saved;
    }
  } catch (error) {
    // storage can be blocked: French then
  }
  return 'fr';
}

function saveLanguage(lang) {
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch (error) {
    // the choice is then only kept until the page is reloaded
  }
}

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
/* The grey line is a shadow, not a border the tabs overlap: an overlap made the row scroll by 2px, and Windows then drew a tiny scrollbar. */
.tabs { display: flex; gap: 6px; margin-bottom: 22px; overflow-x: auto; overflow-y: hidden; box-shadow: inset 0 -2px 0 var(--line); scrollbar-width: none; }
.tabs::-webkit-scrollbar { display: none; }
.tab { appearance: none; background: none; border: 0; border-bottom: 3px solid transparent; padding: 12px 18px; font-weight: 700; color: var(--muted); cursor: pointer; white-space: nowrap; }
.tab:hover { color: var(--ink); }
.tab[aria-selected=true] { color: var(--ink); border-bottom-color: var(--orange); }
.tab:focus-visible, .btn:focus-visible, .row:focus-visible, .link:focus-visible, .lang button:focus-visible { outline: 3px solid rgba(219, 116, 20, 0.45); outline-offset: 2px; }
.tab:focus-visible { outline-offset: -3px; }

.top-actions { display: flex; align-items: center; gap: 10px; }
.lang { display: inline-flex; border: 2px solid var(--orange); border-radius: 4px; overflow: hidden; }
.lang button { appearance: none; border: 0; background: #fff; color: var(--orange-dark); font-weight: 700; font-size: 13px; min-width: 42px; min-height: 32px; padding: 0 10px; cursor: pointer; }
.lang button + button { border-left: 2px solid var(--orange); }
.lang button[aria-pressed=true] { background: var(--orange); color: #fff; }
.lang button:focus-visible { outline-offset: -4px; }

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
.filters select { max-width: min(100%, 280px); }
.filters .grow { flex: 1 1 240px; }
.exports { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 16px; color: var(--muted); font-size: 14px; }

.list { display: grid; gap: 8px; }
.pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin-top: 16px; }
.pages { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.pg { appearance: none; min-width: 40px; min-height: 40px; padding: 0 12px; border: 1px solid var(--field); border-radius: 6px; background: #fff; color: var(--ink); font-weight: 700; cursor: pointer; }
.pg:hover:not(:disabled):not([aria-current=page]) { border-color: var(--orange); background: var(--orange-soft); }
.pg[aria-current=page] { background: var(--orange); border-color: var(--orange); color: #fff; cursor: default; }
.pg:disabled { opacity: 0.45; cursor: not-allowed; }
.pg:focus-visible { outline: 3px solid rgba(219, 116, 20, 0.45); outline-offset: 2px; }
.pg-gap { padding: 0 4px; color: var(--muted); }
.pg-compact { display: none; font-weight: 600; color: var(--ink); padding: 0 6px; }
.per { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font-size: 14px; }
.per select { min-height: 40px; padding: 4px 10px; border: 1px solid var(--field); border-radius: 6px; background: #fff; color: var(--ink); }
#results { scroll-margin-top: 90px; }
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
  .filters select { max-width: 100%; }
  h2 { font-size: 26px; }
  .panel { padding: 16px; }
  .btn { width: 100%; }
  .btn.small, .tab { width: auto; }
  .tab { padding: 12px 12px; }
  .pager { flex-direction: column; align-items: stretch; }
  .pages { justify-content: space-between; }
  .pg-num, .pg-gap { display: none; }
  .pg-compact { display: inline; }
  .per { justify-content: flex-end; }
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
    this._page = 1;
    this._pageSize = DEFAULT_PAGE_SIZE;
    this._confirm = null;
    // What was typed in the payment and cancel forms, kept when Caroline goes back from the confirmation.
    this._draft = {};
    this._settingsDraft = null;
    this._lang = readLanguage();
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
    // translate="no": the browser's own page translation would fight with the FR / EN switch.
    this._root.innerHTML = `<style>${CSS}</style>
      <div class="wrap" role="region" translate="no">
        <div id="chrome"></div>
        <div id="notice" role="status" aria-live="polite"></div>
        <div id="content"></div>
      </div>`;
    this._renderChrome();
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
    this._content.innerHTML = this._loadingHtml();
  }

  // ---------- language ----------

  // Used by the browser test: the texts and writers of this file.
  static get i18n() {
    return { EN, STATUSES, TABS, METHOD_FIELD_LABELS, DEFAULT_ERROR, TIMEOUT_ERROR, serverText, translate, money, longDate, dateRange, isMany, pageNumbers, PAGE_SIZES };
  }

  _t(key, values) {
    return translate(this._lang, key, values);
  }

  // Like _t, but the values are HTML already prepared by the caller (escaped, maybe with <strong>);
  // only the text around them is escaped here.
  _tx(key, values) {
    return esc(this._t(key)).replace(/\{(\w+)\}/g, (whole, name) => (hasOwn(values, name) ? values[name] : whole));
  }

  _money(amount) {
    return money(this._lang, amount);
  }

  _date(value) {
    return longDate(this._lang, value);
  }

  _range(start, end) {
    return dateRange(this._lang, start, end);
  }

  _plural(count, one, many) {
    return `${count} ${this._t(isMany(this._lang, count) ? many : one)}`;
  }

  // The title, the FR / EN switch, the refresh button and the tabs.
  _renderChrome() {
    const wrap = this._root.querySelector('.wrap');
    wrap.setAttribute('lang', this._lang);
    wrap.setAttribute('aria-label', this._t('Tableau de bord Lilika'));
    this._root.getElementById('chrome').innerHTML = `
      <div class="top"><div><h2>${esc(this._t('Tableau de bord Lilika'))}</h2><p class="sub">${esc(this._t('Inscriptions, séjours et paramètres.'))}</p></div>
        <div class="top-actions">
          <div class="lang" role="group" aria-label="${esc(this._t('Langue'))}">${LANGS.map(
            (code) => `<button type="button" lang="${code}" data-action="lang" data-lang="${code}" aria-pressed="${code === this._lang}" title="${code === 'fr' ? 'Français' : 'English'}">${code.toUpperCase()}</button>`
          ).join('')}</div>
          <button type="button" class="btn secondary small" data-action="refresh">${esc(this._t('Actualiser'))}</button></div></div>
      <div class="tabs" role="tablist" aria-label="${esc(this._t('Sections'))}">${TABS.map(
        ([key, label]) => `<button type="button" class="tab" role="tab" id="tab-${key}" data-action="tab" data-tab="${key}" aria-selected="${key === this._tab}">${esc(this._t(label))}</button>`
      ).join('')}</div>`;
  }

  // Keeps what is being typed (a payment, a reason, the settings), so changing language loses nothing.
  _captureForms() {
    const read = (id) => {
      const field = this._root.getElementById(id);
      return field ? field.value : undefined;
    };
    if (this._detailId && !this._confirm && this._root.getElementById('pay-amount')) {
      this._draft = { ...this._draft, amount: read('pay-amount'), method: read('pay-method'), note: read('pay-note') };
    }
    if (this._detailId && !this._confirm && this._root.getElementById('cancel-reason')) {
      this._draft = { ...this._draft, reason: read('cancel-reason') };
    }
    if (!this._detailId && this._tab === 'settings' && this._settings && this._root.getElementById('saveButton')) {
      this._settingsDraft = this._formValues();
    }
  }

  _setLanguage(lang) {
    if (!LANGS.includes(lang) || lang === this._lang) {
      return;
    }
    this._captureForms();
    this._lang = lang;
    saveLanguage(lang);
    debug('language', lang);
    this._say('', '');
    this._renderChrome();
    this._renderContent();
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

  // The message as the server (or this file) wrote it, in French. It is turned into the chosen language when it is shown.
  _rawError(error) {
    return error && typeof error.message === 'string' && error.message ? error.message : DEFAULT_ERROR;
  }

  _errorText(error) {
    return serverText(this._lang, this._rawError(error));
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
      this._content.innerHTML = this._loadingHtml();
    }
    try {
      const [bookings, trips] = await Promise.all([this._rpc('listBookings', {}), this._rpc('listTrips')]);
      this._bookings = bookings;
      this._trips = trips;
      this._loadError = '';
    } catch (error) {
      this._loadError = this._rawError(error);
    }
    this._renderContent();
  }

  async _loadTrips() {
    try {
      this._trips = await this._rpc('listTrips');
      this._loadError = '';
    } catch (error) {
      this._loadError = this._rawError(error);
    }
    this._renderContent();
  }

  async _loadSettings() {
    this._settingsDraft = null;
    this._content.innerHTML = this._loadingHtml();
    try {
      this._settings = await this._rpc('getSettings');
      this._loadError = '';
    } catch (error) {
      this._loadError = this._rawError(error);
    }
    this._renderContent();
  }

  async _openBooking(id) {
    this._detailId = id;
    this._detail = null;
    this._confirm = null;
    this._draft = {};
    this._say('', '');
    this._content.innerHTML = this._loadingHtml();
    try {
      this._detail = await this._rpc('getBooking', { id });
      this._loadError = '';
    } catch (error) {
      this._loadError = this._rawError(error);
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
      case 'lang':
        this._setLanguage(target.dataset.lang);
        break;
      case 'tab':
        this._switchTab(target.dataset.tab);
        break;
      case 'page':
        this._goToPage(Number(target.dataset.page), target.dataset.kind);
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
        this._page = 1;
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
    this._settingsDraft = null;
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
    } else if (target.id === 'f-size') {
      const size = Number(target.value);
      this._pageSize = PAGE_SIZES.includes(size) ? size : DEFAULT_PAGE_SIZE;
    } else {
      return;
    }
    this._page = 1;
    this._renderResults();
  }

  // Changes page, then puts the keyboard focus back on the same kind of button (the buttons are drawn again).
  _goToPage(page, kind) {
    if (!Number.isInteger(page) || page < 1) {
      return;
    }
    this._page = page;
    this._renderResults();
    const results = this._root.getElementById('results');
    if (results && results.getBoundingClientRect().top < 0) {
      results.scrollIntoView({ block: 'start' });
    }
    // Only a button that is shown can take the focus (on a phone the page numbers are hidden).
    const buttons = [...this._root.querySelectorAll('.pg:not(:disabled)')].filter((button) => button.getClientRects().length > 0);
    const same = kind && kind !== 'num' ? buttons.find((button) => button.dataset.kind === kind) : null;
    const target = same || buttons.find((button) => button.getAttribute('aria-current') === 'page') || buttons[0];
    if (target) {
      target.focus({ preventScroll: true });
    }
  }

  _askPayment() {
    const typed = this._root.getElementById('pay-amount').value;
    const amount = parseAmount(typed);
    const method = this._root.getElementById('pay-method').value;
    const note = this._root.getElementById('pay-note').value.trim();
    this._draft = { ...this._draft, amount: typed, method, note };
    if (!(amount > 0)) {
      this._say('error', this._t('Indiquez le montant reçu (par exemple 204,65).'));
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
      this._say('ok', this._t(result.reopened ? 'Règlement enregistré. La réservation était expirée : elle est réactivée.' : 'Règlement enregistré. Le client reçoit un e-mail de confirmation.'));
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
      this._say('ok', this._t('Réservation annulée. Les places sont libérées.'));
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
    button.textContent = this._t('Préparation…');
    try {
      const file = await this._rpc('exportCsv', { kind, tripId });
      if (!file.count) {
        this._say('error', this._t('Aucune ligne à exporter pour cette sélection.'));
      } else {
        this._download(file.filename, file.csv);
        this._say('ok', this._t('{filename} : {count}.', { filename: file.filename, count: this._plural(file.count, 'ligne', 'lignes') }));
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
    const form = this._formValues();
    const values = {
      depositPercent: Number(String(form.depositPercent).replace(',', '.')),
      balanceDaysBefore: Number(form.balanceDaysBefore),
      holdDays: Number(form.holdDays),
      maxParticipantsPerBooking: Number(form.maxParticipantsPerBooking),
      enabledMethods: form.enabledMethods
    };
    this._settings.methods.forEach((method) => {
      values[method.instructionsKey] = form[method.instructionsKey];
    });
    // What was typed stays on the screen if the server refuses it.
    this._settingsDraft = form;
    this._busy = true;
    const button = this._root.getElementById('saveButton');
    button.disabled = true;
    button.textContent = this._t('Enregistrement…');
    try {
      this._settings = await this._rpc('saveSettings', values);
      this._settingsDraft = null;
      this._say('ok', this._t("Paramètres enregistrés. Ils s'appliquent tout de suite à la page de réservation."));
    } catch (error) {
      this._say('error', this._errorText(error));
    } finally {
      this._busy = false;
    }
    this._renderContent();
  }

  // ---------- rendering ----------

  _loadingHtml() {
    return `<div class="state"><span class="spinner"></span>${esc(this._t('Chargement…'))}</div>`;
  }

  _renderContent() {
    if (this._loadError) {
      this._content.innerHTML = `<div class="state"><p>${esc(serverText(this._lang, this._loadError))}</p><button type="button" class="btn" data-action="retry">${esc(this._t('Réessayer'))}</button></div>`;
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

  _statusLabel(code) {
    const known = STATUSES.find(([value]) => value === code);
    return known ? this._t(known[1]) : code || '';
  }

  _methodLabel(value, fallback) {
    return METHOD_FIELD_LABELS[value] ? this._t(METHOD_FIELD_LABELS[value]) : fallback || value || '';
  }

  _statusBadge(booking) {
    return `<span class="badge ${STATUS_CLASS[booking.status] || 's-off'}">${esc(this._statusLabel(booking.status))}</span>`;
  }

  _renderBookings() {
    if (!this._bookings) {
      this._content.innerHTML = this._loadingHtml();
      return;
    }
    const t = (key, values) => esc(this._t(key, values));
    const trips = this._trips || [];
    const tripOptions = [`<option value="">${t('Tous les séjours')}</option>`]
      .concat(trips.map((trip) => `<option value="${esc(trip._id)}"${trip._id === this._filters.tripId ? ' selected' : ''}>${esc(trip.title)} (${esc(this._range(trip.startDate, trip.endDate))})</option>`))
      .join('');
    const statusOptions = [`<option value="">${t('Tous les statuts')}</option>`]
      .concat(STATUSES.map(([value, label]) => `<option value="${value}"${value === this._filters.status ? ' selected' : ''}>${t(label)}</option>`))
      .join('');
    this._content.innerHTML = `<div id="stats" class="stats"></div>
      <div class="filters">
        <label class="visually-hidden" for="f-status">${t('Statut')}</label><select id="f-status">${statusOptions}</select>
        <label class="visually-hidden" for="f-trip">${t('Séjour')}</label><select id="f-trip">${tripOptions}</select>
        <label class="visually-hidden" for="f-search">${t('Recherche')}</label><input id="f-search" class="grow" type="search" placeholder="${t('Rechercher : nom, e-mail, téléphone, référence')}" value="${esc(this._filters.search)}" autocomplete="off">
      </div>
      <div class="exports"><span>${t('Exporter (CSV) :')}</span>
        <button type="button" class="btn secondary small" data-action="export" data-kind="bookings" data-scope="filter">${t('Inscriptions')}</button>
        <button type="button" class="btn secondary small" data-action="export" data-kind="participants" data-scope="filter">${t('Participants')}</button>
        <button type="button" class="btn secondary small" data-action="export" data-kind="insured" data-scope="filter">${t("Assurés (pour l'assureur)")}</button>
      </div>
      <div id="results" class="list"></div>
      <div id="pager"></div>`;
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
    const t = (key, values) => esc(this._t(key, values));
    const ofTrip = (this._bookings || []).filter((booking) => !this._filters.tripId || booking.tripId === this._filters.tripId);
    const group = (status) => ofTrip.filter((booking) => booking.status === status);
    const waiting = group('pending_payment');
    const deposit = group('deposit_paid');
    const sum = (list, read) => list.reduce((total, booking) => total + read(booking), 0);
    stats.innerHTML = `
      <div class="stat"><b>${waiting.length}</b><span>${t('En attente de règlement')}</span><small>${t('{amount} à recevoir', { amount: this._money(sum(waiting, (b) => b.dueNow - b.amountPaid)) })}</small></div>
      <div class="stat"><b>${deposit.length}</b><span>${t('Acomptes reçus')}</span><small>${t('{amount} de soldes à recevoir', { amount: this._money(sum(deposit, (b) => b.balanceDue)) })}</small></div>
      <div class="stat"><b>${group('paid').length}</b><span>${t('Réglées')}</span><small>${esc(this._plural(sum(group('paid'), (b) => b.participantsCount), 'participant', 'participants'))}</small></div>
      <div class="stat"><b>${esc(this._money(sum(ofTrip, (b) => b.amountPaid)))}</b><span>${t('Encaissé')}</span><small>${t('sur {count}', { count: this._plural(ofTrip.length, 'inscription', 'inscriptions') })}</small></div>`;

    const rows = this._filtered();
    const pager = this._root.getElementById('pager');
    if (!rows.length) {
      results.innerHTML = `<div class="state">${t((this._bookings || []).length ? 'Aucune inscription ne correspond à ces filtres.' : 'Aucune inscription pour le moment.')}</div>`;
      pager.innerHTML = '';
      return;
    }
    // One page at a time. A filter, the page size or a refresh can leave the page too far: go back to the last one.
    const pages = Math.max(1, Math.ceil(rows.length / this._pageSize));
    this._page = Math.min(Math.max(1, this._page), pages);
    const start = (this._page - 1) * this._pageSize;
    const visible = rows.slice(start, start + this._pageSize);
    pager.innerHTML = this._pagerHtml(rows.length, pages, start, visible.length);
    results.innerHTML = visible
      .map(
        (booking) => `<button type="button" class="row" data-action="open" data-id="${esc(booking._id)}" aria-label="${t('Ouvrir {reference}, {name}', { reference: booking.reference, name: booking.leadName })}">
          <span><strong>${esc(booking.reference)}</strong><small>${esc(this._date(booking.createdAt))}</small></span>
          <span class="c-trip"><strong>${esc(booking.tripTitle)}</strong><small>${esc(this._range(booking.tripStart, booking.tripEnd))}${booking.optionLabel ? ' · ' + esc(booking.optionLabel) : ''} · ${esc(this._plural(booking.participantsCount, 'personne', 'personnes'))}</small></span>
          <span class="c-client"><strong>${esc(booking.leadName)}</strong><small>${esc(booking.leadEmail)}</small></span>
          <span class="money"><strong>${esc(this._money(booking.total))}</strong><small>${t('Reçu {amount}', { amount: this._money(booking.amountPaid) })}</small></span>
          <span>${this._statusBadge(booking)}</span></button>`
      )
      .join('');
  }

  // "Bookings 21 to 40 of 87", the page buttons and the page size. A short list has no pager at all.
  _pagerHtml(total, pages, start, shown) {
    if (total <= PAGE_SIZES[0]) {
      return '';
    }
    const t = (key, values) => esc(this._t(key, values));
    const page = this._page;
    const button = (kind, label, target, disabled) =>
      `<button type="button" class="pg" data-action="page" data-kind="${kind}" data-page="${target}"${disabled ? ' disabled' : ''}>${label}</button>`;
    const numbers = pageNumbers(page, pages)
      .map((number) =>
        number === '…'
          ? '<span class="pg-gap" aria-hidden="true">…</span>'
          : `<button type="button" class="pg pg-num" data-action="page" data-kind="num" data-page="${number}" aria-label="${t('Page {page}', { page: number })}"${number === page ? ' aria-current="page"' : ''}>${number}</button>`
      )
      .join('');
    const nav =
      pages > 1
        ? `<nav class="pages" aria-label="${t('Pagination')}">${button('prev', t('Précédent'), page - 1, page <= 1)}${numbers}<span class="pg-compact">${t('Page {page} sur {pages}', { page, pages })}</span>${button('next', t('Suivant'), page + 1, page >= pages)}</nav>`
        : '';
    const sizes = PAGE_SIZES.map((size) => `<option value="${size}"${size === this._pageSize ? ' selected' : ''}>${size}</option>`).join('');
    return `<div class="pager"><span class="sub">${t('Inscriptions {from} à {to} sur {total}', { from: start + 1, to: start + shown, total })}</span>${nav}<label class="per"><span>${t('Par page :')}</span><select id="f-size">${sizes}</select></label></div>`;
  }

  // A line "label ... value". A line without a value is left out, but a zero is a value.
  _kv(label, value, extra = '') {
    return value || value === 0 ? `<div class="kv${extra ? ' ' + extra : ''}"><span>${esc(label)}</span><span>${value}</span></div>` : '';
  }

  _renderDetail() {
    if (!this._detail) {
      return;
    }
    const t = (key, values) => esc(this._t(key, values));
    const { booking, participants, payments } = this._detail;
    const mail = booking.leadEmail ? `<a href="mailto:${esc(booking.leadEmail)}">${esc(booking.leadEmail)}</a>` : '';
    const phone = booking.leadPhone ? `<a href="tel:${esc(booking.leadPhone.replace(/[^\d+]/g, ''))}">${esc(booking.leadPhone)}</a>` : '';
    const reasons = { hold_expired: "La place gardée n'a pas été réglée à temps.", participants_failed: 'Réservation incomplète.' };
    const why = booking.cancelReason ? esc(reasons[booking.cancelReason] ? this._t(reasons[booking.cancelReason]) : booking.cancelReason) : '';
    const money = (amount) => esc(this._money(amount));
    const day = (value) => esc(this._date(value));

    this._content.innerHTML = `<button type="button" class="btn secondary small back" data-action="back">${t('← Retour aux inscriptions')}</button>
      <div class="panel">
        <div class="d-head"><div><h3 tabindex="-1" data-focus>${esc(booking.reference)}</h3>
          <p class="sub">${esc(booking.tripTitle)} · ${esc(this._range(booking.tripStart, booking.tripEnd))}${booking.optionLabel ? ' · ' + esc(booking.optionLabel) : ''}</p></div>${this._statusBadge(booking)}</div>
        <div class="grid2">
          <div class="box"><h4>${t('Montants')}</h4>
            ${this._kv(this._t('Séjour'), money(booking.tripTotal))}
            ${this._kv(booking.insuranceName || this._t('Assurance'), booking.insuranceAmount > 0 ? money(booking.insuranceAmount) : '')}
            ${this._kv(this._t('Total'), money(booking.total), 'total')}
            ${this._kv(this._t("À régler à l'inscription"), money(booking.dueNow))}
            ${this._kv(this._t('Déjà reçu'), money(booking.amountPaid), 'total')}
            ${this._kv(this._t('Reste à régler'), booking.balanceDue > 0 ? money(booking.balanceDue) : '')}
            ${this._kv(this._t('Solde avant le'), day(booking.balanceDueDate))}
            ${this._kv(this._t('Mode'), t(booking.paymentMode === 'full' ? 'Paiement intégral' : 'Acompte puis solde'))}
            ${this._kv(this._t('Moyen choisi'), esc(this._methodLabel(booking.paymentMethod, booking.methodLabel)))}
            ${booking.status === 'pending_payment' ? this._kv(this._t("Place gardée jusqu'au"), day(booking.holdUntil)) : ''}</div>
          <div class="box"><h4>${t('Contact principal')}</h4>
            ${this._kv(this._t('Nom'), esc(booking.leadName))}
            ${this._kv(this._t('E-mail'), mail)}
            ${this._kv(this._t('Téléphone'), phone)}
            ${this._kv(this._t('Inscrit le'), day(booking.createdAt))}
            ${this._kv(this._t('CGV acceptées le'), day(booking.termsAcceptedAt))}
            ${this._kv(this._t('Remarques'), esc(booking.notes))}
            ${why ? this._kv(this._t("Motif d'annulation"), why) : ''}</div>
        </div>
      </div>
      <div class="panel"><h4>${t('Règlements reçus')}</h4>${
        payments.length
          ? payments.map((p) => this._kv(`${this._date(p.paidAt)} · ${this._methodLabel(p.method, p.methodLabel)}${p.note ? ' · ' + p.note : ''}`, money(p.amount))).join('')
          : `<p class="sub">${t('Aucun règlement enregistré.')}</p>`
      }</div>
      <div class="panel" id="actions"></div>
      <div class="panel"><h4>${t('Participants ({count})', { count: participants.length })}</h4>${participants.map((person) => this._renderPerson(person)).join('')}</div>`;
    this._renderActions();
  }

  _renderPerson(person) {
    const line = (key, value) => (value ? `<dt>${esc(this._t(key))}</dt><dd>${esc(value)}</dd>` : '');
    return `<div class="person"><h4>${esc(person.firstName)} ${esc(person.lastName)}${person.isLead ? ` <span class="tag">${esc(this._t('Contact principal'))}</span>` : ''}</h4><dl>
      ${line('E-mail', person.email)}${line('Téléphone', person.phone)}${line('Date de naissance', person.birthDateText)}${line('Lieu de naissance', person.birthPlace)}
      ${line('Adresse', person.address)}${line('Personne à prévenir', [person.emergencyName, person.emergencyPhone].filter(Boolean).join(' · '))}${line('Remarques', person.notes)}</dl></div>`;
  }

  // The payment and cancel forms. Both ask once more before anything is saved.
  _renderActions() {
    const box = this._root.getElementById('actions');
    if (!box || !this._detail) {
      return;
    }
    const t = (key, values) => esc(this._t(key, values));
    const { booking } = this._detail;
    const confirm = this._confirm;
    if (confirm && confirm.kind === 'pay') {
      box.innerHTML = `<h4>${t('Règlement reçu')}</h4><div class="confirm"><p>${this._tx('Enregistrer {amount} reçus par {method} pour {reference} ? Le client reçoit un e-mail de confirmation et cette action ne peut pas être annulée.', {
        amount: `<strong>${esc(this._money(confirm.amount))}</strong>`,
        method: `<strong>${esc(this._methodLabel(confirm.method))}</strong>`,
        reference: esc(booking.reference)
      })}</p>
        <div class="btns"><button type="button" class="btn" data-action="pay-do">${t('Oui, enregistrer le règlement')}</button><button type="button" class="btn secondary" data-action="confirm-back">${t('Modifier')}</button></div></div>`;
      return;
    }
    if (confirm && confirm.kind === 'cancel') {
      box.innerHTML = `<h4>${t('Annuler la réservation')}</h4><div class="confirm"><p>${t("Annuler {reference} ? Les places sont libérées et la liste d'attente est prévenue. Le client n'est pas prévenu par e-mail : pensez à le contacter.", { reference: booking.reference })}</p>
        <div class="btns"><button type="button" class="btn danger" data-action="cancel-do">${t('Oui, annuler la réservation')}</button><button type="button" class="btn secondary" data-action="confirm-back">${t('Retour')}</button></div></div>`;
      return;
    }

    let html = '';
    const draft = this._draft || {};
    if (booking.canReceivePayment) {
      const proposed = draft.amount !== undefined ? draft.amount : booking.amountToReceive > 0 ? String(booking.amountToReceive).replace('.', this._lang === 'en' ? '.' : ',') : '';
      const chosenMethod = draft.method || booking.paymentMethod;
      html += `<h4>${t('Règlement reçu')}</h4>
        ${booking.status === 'expired' ? `<p class="sub" style="margin-bottom:12px">${t('Cette réservation a expiré. Un règlement la réactive si les places sont encore libres.')}</p>` : ''}
        <form data-submit="pay-ask" novalidate><div class="form-row">
          <label class="field"><span>${t('Montant reçu (€)')}</span><input id="pay-amount" inputmode="decimal" autocomplete="off" value="${esc(proposed)}"><small>${booking.amountToReceive > 0 ? t('Proposé : {amount}', { amount: this._money(booking.amountToReceive) }) : ''}</small></label>
          <label class="field"><span>${t('Moyen de règlement')}</span><select id="pay-method">${this._detail.methods
            .map((m) => `<option value="${esc(m.value)}"${m.value === chosenMethod ? ' selected' : ''}>${esc(this._methodLabel(m.value, m.label))}</option>`)
            .join('')}</select></label>
          <label class="field"><span>${t('Note (facultatif)')}</span><input id="pay-note" autocomplete="off" maxlength="200" value="${esc(draft.note || '')}" placeholder="${t('n° de chèque, date du virement')}"></label></div>
        <button type="submit" class="btn">${t('Enregistrer le règlement')}</button></form>`;
    } else if (booking.status === 'paid') {
      html += `<h4>${t('Règlement')}</h4><p class="sub">${t('Cette réservation est entièrement réglée.')}</p>`;
    } else if (booking.status === 'cancelled') {
      html += `<h4>${t('Réservation annulée')}</h4><p class="sub">${t('Aucun règlement ne peut plus être enregistré.')}</p>`;
    }
    if (booking.status !== 'cancelled') {
      html += `<hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
        <h4>${t('Annuler la réservation')}</h4>
        <form data-submit="cancel-ask" novalidate><label class="field"><span>${t('Motif (facultatif)')}</span><input id="cancel-reason" autocomplete="off" maxlength="200" value="${esc(draft.reason || '')}" placeholder="${t('demande du client, doublon')}"></label>
        <button type="submit" class="btn danger">${t('Annuler cette réservation')}</button></form>`;
    }
    box.innerHTML = html;
  }

  _renderTrips() {
    const trips = this._trips || [];
    if (!trips.length) {
      this._content.innerHTML = `<div class="state">${esc(this._t('Aucun séjour.'))}</div>`;
      return;
    }
    const t = (key, values) => esc(this._t(key, values));
    this._content.innerHTML = `<div class="panel">${trips
      .map((trip) => {
        const open = this._waitlists[trip._id];
        const waitingRows = Array.isArray(open) ? open : null;
        const notified = trip.waitlistNotified ? `(${esc(this._plural(trip.waitlistNotified, 'prévenue', 'prévenues'))})` : '';
        return `<div class="trip">
          <div><h4>${esc(trip.title)}${trip.published ? '' : `<span class="tag">${t('Masqué')}</span>`}${trip.isPast ? `<span class="tag">${t('Passé')}</span>` : ''}</h4><p class="sub">${esc(this._range(trip.startDate, trip.endDate))}</p>
            <div class="acts">
              <button type="button" class="btn secondary small" data-action="trip-bookings" data-trip="${esc(trip._id)}">${t('Voir les inscriptions')}</button>
              <button type="button" class="btn secondary small" data-action="export" data-kind="participants" data-trip="${esc(trip._id)}">${t('Participants (CSV)')}</button>
              <button type="button" class="btn secondary small" data-action="export" data-kind="insured" data-trip="${esc(trip._id)}">${t('Assurés (CSV)')}</button></div></div>
          <div><h4>${t('Places')}</h4>
            ${this._kv(this._t('Libres'), this._tx('{left} sur {total}', { left: `<strong>${trip.placesLeft}</strong>`, total: trip.totalPlaces }))}
            ${this._kv(this._t('Réservées en ligne'), trip.bookedPlaces)}
            ${this._kv(this._t('Prises hors site'), trip.manualPlaces)}</div>
          <div><h4>${t('Inscriptions')}</h4>
            ${this._kv(this._t('En attente de règlement'), trip.pending)}
            ${this._kv(this._t('Acompte reçu'), trip.depositPaid)}
            ${this._kv(this._t('Réglées'), trip.paid)}
            ${this._kv(this._t("Liste d'attente"), `<button type="button" class="link" data-action="waitlist" data-trip="${esc(trip._id)}" aria-expanded="${Boolean(open)}">${trip.waitlist} ${notified}</button>`)}</div>
          ${open === 'loading' ? `<div class="waitbox"><span class="spinner"></span>${t('Chargement…')}</div>` : ''}
          ${waitingRows ? `<div class="waitbox">${
            waitingRows.length
              ? `<table><thead><tr><th>${t('Nom')}</th><th>${t('E-mail')}</th><th>${t('Téléphone')}</th><th>${t('Depuis le')}</th><th>${t('Prévenue le')}</th></tr></thead><tbody>${waitingRows
                  .map((row) => `<tr><td>${esc(row.name)}</td><td>${esc(row.email)}</td><td>${esc(row.phone)}</td><td>${esc(this._date(row.since))}</td><td>${esc(this._date(row.notifiedAt))}</td></tr>`)
                  .join('')}</tbody></table>`
              : t("Personne sur la liste d'attente.")
          }</div>` : ''}
        </div>`;
      })
      .join('')}</div>`;
  }

  // What is in the settings form right now (texts as typed), so a change of language or a failed save keeps it.
  _formValues() {
    const read = (id) => {
      const field = this._root.getElementById(id);
      return field ? field.value : '';
    };
    const values = {
      depositPercent: read('s-depositPercent'),
      balanceDaysBefore: read('s-balanceDaysBefore'),
      holdDays: read('s-holdDays'),
      maxParticipantsPerBooking: read('s-maxParticipantsPerBooking'),
      enabledMethods: [...this._root.querySelectorAll('input[name=method]:checked')].map((input) => input.value)
    };
    this._settings.methods.forEach((method) => {
      values[method.instructionsKey] = read(`s-${method.instructionsKey}`);
    });
    return values;
  }

  _renderSettings() {
    const { values: saved, methods, ribUrl } = this._settings;
    const values = this._settingsDraft || saved;
    const t = (key, extra) => esc(this._t(key, extra));
    const number = (key, label, hint, min, max, step = 1) =>
      `<label class="field"><span>${t(label)}</span><input id="s-${key}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${esc(values[key])}"><small>${t(hint)}</small></label>`;
    const link = safeHref(ribUrl) ? `<a href="${esc(safeHref(ribUrl))}" target="_blank" rel="noopener">${t('voir le fichier')}</a>` : '';
    this._content.innerHTML = `<div class="panel"><h3 style="margin-bottom:16px">${t('Paramètres')}</h3>
      <form data-submit="save-settings" novalidate>
        <div class="form-row" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          ${number('depositPercent', 'Acompte (%)', "Part payée à l'inscription", 1, 100, 'any')}
          ${number('balanceDaysBefore', 'Solde (jours avant le départ)', 'Date limite du solde', 0, 365)}
          ${number('holdDays', 'Place gardée (jours)', 'Pour un règlement hors ligne', 1, 60)}
          ${number('maxParticipantsPerBooking', 'Participants par réservation', 'Maximum', 1, 50)}</div>
        <h4 style="margin-top:8px">${t('Moyens de règlement proposés')}</h4>
        <div class="checks">${methods
          .map((m) => `<label><input type="checkbox" name="method" value="${esc(m.value)}"${values.enabledMethods.includes(m.value) ? ' checked' : ''}>${esc(this._methodLabel(m.value, m.label))}</label>`)
          .join('')}</div>
        <h4>${t('Informations de règlement montrées au client')}</h4>
        <p class="sub" style="margin-bottom:12px">${t("Ce texte apparaît sur la page de réservation et dans l'e-mail. Laissez vide pour afficher « Lilika vous communique très prochainement les informations de règlement ».")}</p>
        ${methods
          .map(
            (m) => `<label class="field"><span>${esc(this._methodLabel(m.value, m.label))}</span><textarea id="s-${esc(m.instructionsKey)}" maxlength="1000">${esc(values[m.instructionsKey] || '')}</textarea>${
              m.value === 'transfer' ? `<small>${link ? this._tx('RIB à télécharger : {link}', { link }) : t("Le RIB (PDF) s'ajoute dans le champ « ribPdf » des paramètres du site.")}</small>` : ''
            }</label>`
          )
          .join('')}
        <button type="submit" class="btn" id="saveButton">${t('Enregistrer les paramètres')}</button>
      </form></div>`;
  }
}

if (!customElements.get(TAG)) {
  customElements.define(TAG, LilikaAdmin);
  debug('file loaded, <' + TAG + '> registered');
} else {
  debug('file loaded, but <' + TAG + '> was already registered');
}
