/* Library Management and Resource Reservation System: front end.
   Plain JavaScript. Each screen is a function that returns HTML;
   the URL hash (#/books) decides which screen is shown. */

// ---------------------------------------------------------------- State
// With a database (js/config.js filled in) the server owns the data and this
// browser keeps only the session token and a copy for offline viewing.
const STORE = DB_ON ? 'library-app-db-v1' : 'library-app-v1';
let state = load();

function emptyState() {
  return { loggedIn: false, token: null, onboarded: false, catalog: null, past: 0, myRatings: {}, syncedAt: '',
    reservations: [], loans: [], waitlist: [], settings: { waitlist: true, due: true } };
}
function load() {
  const fresh = DB_ON ? emptyState : startingState;
  try { return JSON.parse(localStorage.getItem(STORE)) || fresh(); }
  catch (e) { return fresh(); }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private window */ }
}

// Things that are not saved: filters, selections, demo switches
const demo = { offline: false, serverError: false, expired: false, denied: false, netError: false, allTaken: false, slotTaken: false, emptyLists: false };
const defaultUi = () => ({ view: 'map', floor: 1, day: 'Today', time: '10:00', power: true,
  selected: null, slot: null, slotError: '', quickError: '', quickSkip: [], busy: false,
  query: '', category: 'All', name: '', signupError: '', reporting: false, reportSent: false, loginError: {}, email: '', password: '', show: false, after: null, slide: 0, askedNotify: false });
let ui = defaultUi();

const screenEl = document.getElementById('screen');
const tabsEl = document.getElementById('tabs');
const toastEl = document.getElementById('toast');
const dialogEl = document.getElementById('dialog');

// ---------------------------------------------------------------- Database
let dbDown = false;       // the last request to the database failed
let refreshCount = 0;     // lets us ignore answers that arrive out of order

// Replace the mock spaces, books and user with what the database says
function useCatalog(catalog) {
  SPACES.splice(0, SPACES.length, ...catalog.spaces);
  BOOKS.splice(0, BOOKS.length, ...catalog.books);
  Object.assign(USER, catalog.user || { name: '', email: '' });
}
if (DB_ON) useCatalog(state.catalog || { spaces: [], books: [] });

function forgetUser() {
  Object.assign(state, { token: null, loggedIn: false, past: 0, myRatings: {}, reservations: [], loans: [], waitlist: [] });
  if (state.catalog) delete state.catalog.user;
  Object.assign(USER, { name: '', email: '' });
}

async function refresh() {
  if (!DB_ON) return;
  const mine = ++refreshCount;
  try {
    let data;
    try { data = await rpc('get_data', { p_token: state.token }); }
    catch (e) {
      if (e.message !== 'SESSION_EXPIRED') throw e;
      forgetUser();
      data = await rpc('get_data', { p_token: null });
    }
    if (mine !== refreshCount) return;
    state.catalog = { spaces: data.spaces, books: data.books, user: data.user && { name: data.user.name, email: data.user.email } };
    useCatalog(state.catalog);
    if (data.user) {
      Object.assign(state, { loggedIn: true, settings: data.user.settings, reservations: data.reservations,
        past: data.past, loans: data.loans, waitlist: data.waitlist, myRatings: data.myRatings });
    }
    state.syncedAt = clock();
    dbDown = false;
    save();
  } catch (e) {
    console.warn(e);
    dbDown = true;
  }
}

// Change something on the server, then read the new data back
async function write(name, args) {
  const result = await rpc(name, { p_token: state.token, ...args });
  await refresh();
  return result;
}

// Shows what went wrong with a database request
function failed(e) {
  if (e.message === 'SESSION_EXPIRED') { forgetUser(); save(); render(); sessionExpired(); return; }
  render();
  toast(e instanceof TypeError ? 'No internet. Check your connection and try again.' : esc(e.message));
}

// Background refresh when a screen opens, so other people's bookings appear
async function refreshScreen() {
  const from = location.hash;
  await refresh();
  if (location.hash !== from || ui.busy || !dialogEl.hidden) return;
  // on Books only redraw the list, so typing in the search box is not interrupted
  const results = route().name === 'books' && document.getElementById('results');
  if (results && !dbDown) results.innerHTML = bookResults();
  else render();
}

// ---------------------------------------------------------------- Helpers
const space = id => SPACES.find(s => s.id === id);
const book = id => BOOKS.find(b => b.id === id);
const end = (start, hours = 1) => String(parseInt(start, 10) + hours).padStart(2, '0') + ':00';
const range = (start, hours = 1) => `${start} – ${end(start, hours)}`;
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shortDate = d => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const daysLeft = d => Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 10 < 4 && (n % 100 < 11 || n % 100 > 13) ? n % 10 : 0]);
const place = s => `Floor ${s.floor}${s.feature ? ' · ' + s.feature : ''}`;
const reservations = () => demo.emptyLists ? [] : state.reservations;
const loans = () => demo.emptyLists ? [] : state.loans;
const waiting = () => demo.emptyLists ? [] : state.waitlist;
const offline = () => demo.offline || !navigator.onLine;
const clock = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const freeCopies = b => b.free - (state.loans.some(l => l.book === b.id && l.fresh) ? 1 : 0);

// Is this space booked (by anyone) at this day and time?
function isTaken(s, day, time) {
  if (state.reservations.some(r => r.space === s.id && r.day === day &&
      time >= r.start && time < end(r.start, r.hours))) return true;
  if (day !== 'Today') return (s.takenTomorrow || []).includes(time);
  if (demo.allTaken && time < '14:00') return true;
  return s.taken.includes(time);
}
const isPast = (day, time) => day === 'Today' && PAST_SLOTS.includes(time);
const hoursBooked = day => state.reservations.filter(r => r.day === day).reduce((t, r) => t + r.hours, 0);

// First free space from the current hour onwards (Quick Reserve and empty states)
function nextFree(skip = []) {
  for (const time of SLOTS.filter(t => t >= NOW_SLOT)) {
    const free = SPACES.filter(s => !skip.includes(s.id) && !isTaken(s, 'Today', time));
    const best = free.find(s => s.feature === 'Power outlet') || free[0];
    if (best) return { space: best, time };
  }
  return null;
}

// ---------------------------------------------------------------- Navigation
function go(path) {
  if (location.hash === '#/' + path) render();
  else location.hash = '/' + path;
}
function route() {
  const [name = 'home', id] = location.hash.replace('#/', '').split('/');
  return { name: name || 'home', id };
}
function back() {
  if (history.state && history.state.inside) history.back();
  else go('home');
}

// Shows a spinner for a moment, as a real server request would
let loadingTimer;
let loading = false;
function startLoading() {
  loading = true;
  clearTimeout(loadingTimer);
  loadingTimer = setTimeout(() => { loading = false; render(); }, 600);
}

// ---------------------------------------------------------------- Shared pieces
const header = (title, showBack) => `<header>${showBack ?
  `<button class="back" data-do="back" aria-label="Back">${icon('arrow_back')}</button>` : ''}<h1>${title}</h1></header>`;

const button = (label, action, style = 'primary', extra = '') =>
  `<button class="btn ${style}" data-do="${action}" ${extra}>${label}</button>`;

const busyButton = label => `<button class="btn primary loading" disabled>${label} <span class="spinner"></span></button>`;

const loader = text => `<div class="loader" role="status"><span>${text}</span><span class="spinner"></span></div>`;

const emptyBlock = (iconName, title, text, actions) =>
  `<div class="state"><div class="big">${icon(iconName, 48)}</div><h3>${title}</h3><p class="muted">${text}</p>${actions}</div>`;

const errorBlock = title =>
  emptyBlock('search_off', title, 'Check your connection and try again.', button('Try again', 'retry', 'secondary'));

const banner = (type, iconName, text) =>
  `<div class="banner ${type}" role="alert">${icon(iconName)}<span>${text}</span></div>`;

const offlineBanner = () => `<div class="banner offline" role="status">${icon('wifi_off')}
  <span>You're offline. Showing what we saved at ${state.syncedAt || clock()}.</span><button data-do="reconnect">Try again</button></div>`;

const serverError = () => `<div class="state"><span style="color:var(--error)">${icon('cloud_off', 48)}</span><h3>The library system isn't responding</h3>
  <p class="muted">Your reservations and books are safe. Try again in a minute.</p>${button('Try again', 'retry', 'secondary')}
  ${button('Back to Home', 'server-home', 'text')}</div>`;

const spaceCard = (s, extra = '') => `<div class="card"><div class="row"><div class="circle">${icon('event_seat_fill')}</div>
  <div><h3>${s.name}</h3><p class="caption">${place(s)}</p></div></div>${extra}</div>`;

function bookCard(b, line, tone) {
  return `<button class="card book" data-do="open-book" data-id="${b.id}"><span class="cover">${b.short}</span>
    <span><h3>${b.title}</h3><span class="caption">${b.author}</span>
    <span class="caption ${tone}">${tone === 'ok' ? icon('check_circle', 16) + ' ' : ''}${line}</span></span></button>`;
}

// ---------------------------------------------------------------- Screens
const SLIDES = [
  ['event_seat', "See what's free before you leave", 'Check live study spaces and books from anywhere on campus.'],
  ['schedule', 'Reserve a space in a few taps', 'Pick a cubicle or room and a time that suits you.'],
  ['menu_book', 'Never miss a book', 'Join a waitlist and see your due dates in one place.'],
];

const screens = {

  // First use
  welcome() {
    const [art, title, text] = SLIDES[ui.slide];
    return `<div class="onboard">${button('Skip', 'finish-welcome', 'text skip')}
      <div class="art">${icon(art, 48)}</div><h2>${title}</h2><p class="muted">${text}</p>
      <div class="dots" aria-label="Step ${ui.slide + 1} of 3">${SLIDES.map((_, i) => `<i class="${i === ui.slide ? 'on' : ''}"></i>`).join('')}</div>
      <div class="bottom" style="width:100%">${button(ui.slide < 2 ? 'Next' : 'Get started', 'next-slide')}</div></div>`;
  },

  // S-01 Home
  home() {
    const failed = demo.netError;
    const next = nextFree();
    const nowFree = type => SPACES.filter(s => s.type === type && !isTaken(s, 'Today', NOW_SLOT)).length;
    const counts = demo.allTaken ? [0, 0, 0] : [nowFree('room'), nowFree('cubicle'), PCS_FREE];
    const quick = loading || failed ? button('Quick Reserve', 'quick', 'primary', 'disabled')
      : demo.allTaken ? button(`Reserve ${next.time}`, 'quick') : button('Quick Reserve', 'quick');
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
    let html = header('Home') + (offline() ? offlineBanner() : '') + `<p class="muted">${greeting}${USER.name ? ', ' + esc(USER.name.split(' ')[0]) : ''}</p>
      ${offline() ? button('Reserving needs internet', 'none', 'primary', 'disabled') : quick}<h2>Free now</h2>`;
    if (loading) return html + loader('Checking live availability…');
    if (failed) return html + errorBlock("Couldn't load live availability");

    html += `<div class="stats">${['Rooms', 'Cubicles', 'PCs'].map((label, i) =>
      `<div class="card stat ${counts[i] ? '' : 'zero'}"><b>${counts[i]}</b><span class="caption">${label} free</span></div>`).join('')}</div>`;
    if (demo.allTaken) html += `<p class="muted">Every space is taken right now.<br>Next free: ${next.space.name} at ${next.time}.</p>`;

    const mine = state.loggedIn && reservations().find(r => r.day === 'Today');
    if (mine) {
      const s = space(mine.space);
      html += `<button class="plain" data-do="nav" data-to="reservations" style="text-align:left">
        <span class="caption">Your reservation today</span><h3>${s.name} · Floor ${s.floor}</h3>
        <p>Today, ${range(mine.start, mine.hours)}${s.feature ? ' · ' + s.feature : ''}</p></button>`;
    }
    const loan = state.loggedIn && [...loans()].sort((a, b) => a.due.localeCompare(b.due))[0];
    if (loan) {
      html += `<button class="card" data-do="nav" data-to="library"><span class="caption">Next due date</span>
        <h3>${book(loan.book).title}</h3><p class="wait">${dueText(loan.due)}</p></button>`;
    }
    return html;
  },

  // S-02 Floor Map
  map() {
    const chip = (label, action, on = true) =>
      `<button class="chip" data-do="${action}" aria-pressed="${on}">${label}</button>`;
    let html = header('Floor Map') +
      `<div class="segment">${['map', 'list'].map(v =>
        `<button data-do="view" data-id="${v}" aria-pressed="${ui.view === v}">${v === 'map' ? 'Map' : 'List'}</button>`).join('')}</div>
       <div class="chips">${chip('Floor ' + ui.floor, 'floor')}${chip(ui.day, 'day')}
       ${chip(`${ui.time}–${end(ui.time)}`, 'time')}${chip('Power outlet', 'power', ui.power)}</div>`;
    if (loading) return html + loader('Loading Floor Map...');
    if (demo.netError) return html + errorBlock("Couldn't load the Floor Map");

    const onFloor = SPACES.filter(s => s.floor === ui.floor);
    // A space is available if nobody has it and it passes the power filter
    const status = s => isTaken(s, ui.day, ui.time) || isPast(ui.day, ui.time) ? 'Taken'
      : ui.power && s.feature !== 'Power outlet' ? 'No outlet' : 'Free';
    const tile = s => {
      const st = status(s);
      const chosen = ui.selected === s.id && st === 'Free';
      return `<button class="tile ${chosen ? 'selected' : st === 'Free' ? 'free' : 'taken'}" data-do="select" data-id="${s.id}"
        ${st === 'Free' ? '' : 'disabled'} aria-pressed="${chosen}">${s.id}<small>${chosen ? 'Selected' : st}</small></button>`;
    };

    if (ui.view === 'map') {
      html += `<div class="card"><div class="map">${onFloor.map(tile).join('')}
        <div class="tile open">Group area<small>First come</small></div>
        <div class="tile open">Quiet zone<small>First come</small></div></div></div>`;
    } else {
      html += onFloor.map(s => `<button class="card row" data-do="select" data-id="${s.id}" ${status(s) === 'Free' ? '' : 'disabled'}
        aria-pressed="${ui.selected === s.id}" style="${ui.selected === s.id ? 'border:2px solid var(--primary)' : ''}">
        <span class="grow"><h3>${s.name}</h3><span class="caption">${place(s)}</span></span>
        <span class="badge ${status(s) === 'Free' ? 'ok' : ''}">${status(s) === 'Free' ? icon('check_circle', 16) : ''}${status(s)}</span></button>`).join('');
    }

    const chosen = ui.selected && onFloor.find(s => s.id === ui.selected && status(s) === 'Free');
    if (chosen) {
      html += `<p class="caption">${chosen.name} · ${place(chosen)}</p>` +
        button(`Reserve ${chosen.name} · ${ui.time}–${end(ui.time)}`, 'to-reserve', 'primary', `data-id="${chosen.id}"`);
    } else if (!onFloor.some(s => status(s) === 'Free')) {
      const later = SLOTS.find(t => t > ui.time && onFloor.some(s => !isTaken(s, ui.day, t) && (!ui.power || s.feature === 'Power outlet')));
      html += `<p class="caption">No free spaces on Floor ${ui.floor} at ${ui.time}–${end(ui.time)}.<br>${later ? `Next free slot: ${later}–${end(later)}.` : 'Try another day or floor.'}</p>` +
        (later ? button('Reserve', 'jump', 'primary', `data-id="${later}"`) : '');
    } else {
      html += `<p class="caption">Tap a free space to reserve it</p>` + button('My Reservations', 'nav', 'secondary', 'data-to="reservations"');
    }
    return html;
  },

  // S-03 Reserve
  reserve(id) {
    const s = space(id) || space('C4');
    if (ui.slot && (isTaken(s, ui.day, ui.slot) || isPast(ui.day, ui.slot))) ui.slot = null;
    const overLimit = hoursBooked(ui.day) >= DAILY_LIMIT;
    const slots = SLOTS.map(t => {
      const taken = isTaken(s, ui.day, t);
      const chosen = ui.slot === t;
      return `<button class="slot" data-do="slot" data-id="${t}" ${taken || isPast(ui.day, t) ? 'disabled' : ''} aria-pressed="${chosen}">
        ${range(t)}${taken ? ' · Taken' : ''}${chosen ? icon('check_circle', 20) : ''}</button>`;
    }).join('');
    const action = ui.busy ? busyButton('Reserving')
      : !ui.slot ? button('Choose a time', 'reserve', 'primary', 'disabled')
      : button(`Reserve ${range(ui.slot)}`, 'reserve', 'primary', `data-id="${s.id}" ${overLimit ? 'disabled' : ''}`);
    return header('Reserve', true) + spaceCard(s) + `<h3>Choose a time · ${ui.day}</h3>` +
      (ui.slotError ? banner('error', 'error', ui.slotError) : '') +
      (overLimit ? banner('error', 'error', `You already have ${DAILY_LIMIT} hours booked ${ui.day.toLowerCase()}. Cancel a reservation to book another.`) : '') +
      `<div class="slots">${slots}</div><p class="caption">You can reserve up to ${DAILY_LIMIT} hours a day.</p><div class="bottom">${action}</div>`;
  },

  // S-04 Quick Reserve
  quick() {
    const next = nextFree(ui.quickSkip);
    let html = header('Quick Reserve', true);
    if (demo.netError) return html + errorBlock("Couldn't load free spaces");
    if (loading) return html + loader('Finding a free space...');
    if (!next || next.time !== NOW_SLOT) {
      return html + emptyBlock('schedule', 'No free spaces right now',
        next ? `Next free slot: Today, ${range(next.time)}` : 'Try again tomorrow.',
        (next ? button(`Reserve ${next.time}`, 'quick-confirm') : '') + button('Open Floor Map', 'nav', 'secondary', 'data-to="map"'));
    }
    const overLimit = hoursBooked('Today') >= DAILY_LIMIT;
    return html + (ui.quickError ? banner('error', 'error', ui.quickError) : '') +
      (overLimit ? banner('error', 'error', `You already have ${DAILY_LIMIT} hours booked today. Cancel a reservation to book another.`) : '') +
      `<h2>Next free space</h2>` +
      spaceCard(next.space, `<p style="margin:12px 0">Today, ${range(next.time)}</p><span class="badge ok">${icon('check_circle', 16)} Free now</span>`) +
      (next.space.feature ? '<p class="caption">We picked the first free space with a power outlet.</p>' : '') +
      (ui.busy ? busyButton('Reserving') : button('Confirm', 'quick-confirm', 'primary', overLimit ? 'disabled' : '')) +
      button('Choose on Floor Map', 'nav', 'text', `data-to="map" ${ui.busy ? 'disabled' : ''}`);
  },

  // S-05 Reservation Confirmed
  confirmed(id) {
    const r = state.reservations.find(x => x.id === Number(id));
    if (!r) return header('Reservation', true) + emptyBlock('schedule', 'This reservation was cancelled', 'You can book another space.', button('Open Floor Map', 'nav', 'secondary', 'data-to="map"'));
    return header('Reservation Confirmed', true) +
      `<div class="big ok">${icon('check_circle', 64)}</div><h2 class="center">Your space is reserved</h2>` +
      spaceCard(space(r.space), `<p style="margin-top:12px">${r.day}, ${range(r.start, r.hours)}</p>`) +
      `<p class="muted">Arrive within 15 minutes or it will be released.</p>` +
      button('Back to Home', 'nav', 'primary', 'data-to="home"') +
      button('View My Reservations', 'nav', 'secondary', 'data-to="reservations"') +
      button('Cancel reservation', 'ask-cancel', 'danger-text', `data-id="${r.id}"`);
  },

  // S-06 Books
  books() {
    return header('Books') +
      `<div class="search">${icon('search', 20)}<input id="q" type="search" aria-label="Search by title or author" placeholder="Search by title or author" value="${esc(ui.query)}" autocomplete="off"></div>
       <div class="chips">${['All', 'Computer Science', 'Mathematics', 'Business'].map(c =>
        `<button class="chip" data-do="category" data-id="${c}" aria-pressed="${ui.category === c}">${c}</button>`).join('')}</div>
       <div id="results" style="display:flex;flex-direction:column;gap:12px">${bookResults()}</div>`;
  },

  // S-07 Book Details
  book(id) {
    const b = book(id) || book('dui');
    let html = header('Book Details', true);
    if (loading) return html + loader('Loading book...') + `<div class="bottom">${button('Join Waitlist', 'none', 'primary', 'disabled')}</div>`;
    if (demo.netError) return html + errorBlock("Couldn't load this book");

    const free = freeCopies(b);
    const mine = state.loans.find(l => l.book === b.id);
    const queued = state.waitlist.find(w => w.book === b.id);
    let action;
    if (mine) action = button(`Borrowed · Due ${shortDate(mine.due)}`, 'none', 'primary', 'disabled');
    else if (queued) action = button('Leave waitlist', 'leave', 'danger-text', `data-id="${b.id}"`) +
      button(`On waitlist · You're ${ordinal(queued.position)}`, 'none', 'primary', 'disabled');
    else if (free > 0) action = state.loans.length >= BORROW_LIMIT
      ? banner('warn', 'error', `You can borrow ${BORROW_LIMIT} books at once. Return one to borrow another.`) + button('Borrow', 'none', 'primary', 'disabled')
      : ui.busy ? busyButton('Borrowing') : button('Borrow', 'borrow', 'primary', `data-id="${b.id}"`);
    else action = ui.busy ? busyButton('Joining') : button('Join Waitlist', 'join', 'primary', `data-id="${b.id}"`);

    return html +
      `<div class="row" style="align-items:flex-start"><div class="cover large">${b.title}</div><div class="grow">
         <h3>${b.title}</h3><p class="caption">${b.author}</p><p class="caption" style="color:var(--text)"><span class="star">${icon('star_fill', 16)}</span> ${b.rating} · ${b.ratings + (state.myRatings[b.id] ? 1 : 0)} ratings</p></div></div>` +
      (free > 0 ? `<span class="badge ok">${icon('check_circle', 16)} ${free} of ${b.copies} copies available</span>`
        : `<span class="badge wait">${icon('schedule', 16)} All ${b.copies} copies issued · Back ${shortDate(daysFromNow(6))}</span>`) +
      (free > 0 || mine ? button(state.myRatings[b.id] ? `You rated this ${state.myRatings[b.id]} ★` : 'Rate this book', 'rate', 'secondary', `data-id="${b.id}"`) : '') +
      `<h3>About this book</h3><p class="muted">${b.about}</p><h3>Related books</h3>
       <div class="related">${RELATED.filter(r => r !== b.id).map(r => `<button data-do="open-book" data-id="${r}">${book(r).title}</button>`).join('')}</div>
       <div class="bottom">${action}</div>`;
  },

  // S-08 Waitlist
  waitlist(id) {
    const b = book(id) || book('dui');
    return header('Waitlist', true) +
      (state.settings.waitlist ? '' : banner('warn', 'notifications_off', "Notifications are off, so we can't alert you. You can still check My Library.") + (ui.askedNotify && demo.denied ? button('Not now', 'back', 'text') : button('Turn On', 'notify-on', 'text'))) +
      `<div class="big ok">${icon('check_circle', 64)}</div><h2 class="center">You're on the waitlist</h2>
       <div class="card"><div class="row"><div class="circle">${icon('menu_book_fill')}</div><div><h3>${b.title}</h3><p class="caption">${b.author}</p></div></div>
       <p style="margin-top:12px">Expected back: ${shortDate(daysFromNow(6))}</p></div>
       <p class="muted center">We'll notify you when it's returned. You'll have 48 hours to collect it.</p>` +
      button('View My Library', 'nav', 'primary', 'data-to="library"') + button('Back to Home', 'nav', 'secondary', 'data-to="home"');
  },

  // S-09 My Library
  library() {
    if (!state.loggedIn) return header('My Library') + loggedOutCard();
    if (loading) return header('My Library') + `<h3>Borrowed (${loans().length})</h3>` + loader('Loading your books...');
    if (demo.netError) return header('My Library') + `<h3>Borrowed (${loans().length})</h3>` + errorBlock("Couldn't load your books");
    let html = header('My Library') + `<h3>Borrowed (${loans().length})</h3>`;
    html += loans().length
      ? loans().map(l => bookCard(book(l.book), dueText(l.due), 'wait')).join('')
      : emptyBlock('search_off', 'No borrowed books yet', 'Books you borrow will appear here.', button('Browse books', 'nav', 'secondary', 'data-to="books"'));
    html += `<h3>Waitlist (${waiting().length})</h3>`;
    html += waiting().length
      ? waiting().map(w => bookCard(book(w.book), `You're ${ordinal(w.position)} in line`, 'wait')).join('')
      : '<p class="caption" style="color:var(--text)">Find a book to join its waitlist.</p>';
    return html;
  },

  // S-10 My Reservations
  reservations() {
    if (!state.loggedIn) return header('Reservations', true) + loggedOutCard();
    if (loading) return header('Reservations', true) + loader('Loading your reservations...');
    if (demo.netError) return header('Reservations', true) + errorBlock("Couldn't load your reservations");
    const list = reservations();
    let html = header('Reservations', true) + `<h3>Upcoming (${list.length})</h3>`;
    html += list.length ? list.map(r => {
      const s = space(r.space);
      return `<div class="card row"><div class="circle">${icon('event_seat_fill')}</div><div class="grow">
          <h3>${s.name} · ${place(s)}</h3><p class="caption">${r.day}, ${range(r.start, r.hours)}</p></div></div>` +
        button('Cancel', 'ask-cancel', 'danger-text', `data-id="${r.id}" aria-label="Cancel ${s.name}"`);
    }).join('') : emptyBlock('search_off', 'No upcoming reservations', 'Reserve a study space from the Floor Map.', button('Open Floor Map', 'nav', 'secondary', 'data-to="map"'));
    return html + '<h3>Past</h3><p class="caption" style="color:var(--text)">${DB_ON ? state.past : 2} past reservations</p>';
  },

  // S-11 Account
  account() {
    if (!state.loggedIn) return header('Account') + loggedOutCard();
    return header('Account') +
      `<div class="card"><h3>${esc(USER.name)}</h3><p class="caption" style="margin-top:8px">${esc(USER.email)}</p></div>` +
      button('Settings', 'nav', 'text', 'data-to="settings"') + button('Help & Contact', 'nav', 'text', 'data-to="help"') +
      button('Log out', 'ask-logout', 'danger-text');
  },

  // S-12 Log In
  login() {
    const err = ui.loginError;
    const message = text => `<span class="message" role="alert">${icon('error', 20)}<span>${text}</span></span>`;
    return header('Log In', true) +
      `<form id="login" novalidate style="display:flex;flex-direction:column;gap:16px">
        <label class="field ${err.email ? 'invalid' : ''}">University email
          <input name="email" type="email" autocomplete="username" value="${esc(ui.email)}" placeholder="f240546@cfd.nu.edu.pk">
          ${err.email ? message(err.email) : '<span class="caption">We will never share your email.</span>'}</label>
        <label class="field ${err.password ? 'invalid' : ''}">Password
          <span class="box"><input name="password" type="${ui.show ? 'text' : 'password'}" autocomplete="current-password" value="${esc(ui.password)}">
          <button type="button" class="eye" data-do="eye" aria-label="${ui.show ? 'Hide' : 'Show'} password">${icon(ui.show ? 'visibility_off' : 'visibility')}</button></span>
          ${err.password ? message(err.password) : '<span class="caption">At least 8 characters.</span>'}</label>
        ${ui.busy ? busyButton('Logging in') : '<button class="btn primary" type="submit">Log In</button>'}
      </form>` +
      button('Forgot password?', 'later', 'text') +
      (DB_ON ? button('New here? Create account', 'nav', 'text', 'data-to="signup"') : button('New here? Create account', 'later', 'text'));
  },

  // Create account (only with a database)
  signup() {
    return header('Create Account', true) +
      `<form id="signup" novalidate style="display:flex;flex-direction:column;gap:16px">
        <label class="field">Full name<input name="name" autocomplete="name" maxlength="60" value="${esc(ui.name)}"></label>
        <label class="field">University email<input name="email" type="email" autocomplete="username" value="${esc(ui.email)}" placeholder="f240546@cfd.nu.edu.pk"></label>
        <label class="field">Password<input name="password" type="password" autocomplete="new-password" value="${esc(ui.password)}">
          <span class="caption">At least 8 characters.</span></label>
        ${ui.signupError ? banner('error', 'error', esc(ui.signupError)) : ''}
        ${ui.busy ? busyButton('Creating account') : '<button class="btn primary" type="submit">Create account</button>'}
      </form>`;
  },

  // S-13 Settings
  settings() {
    const row = (key, label) => `<button class="card switch-row" role="switch" aria-checked="${state.settings[key]}" data-do="toggle" data-id="${key}">
      <span>${label}</span><span class="switch"></span></button>`;
    return header('Settings', true) + '<h3>Notifications</h3>' + row('waitlist', 'Waitlist alerts') + row('due', 'Due-date reminder (2 days before)');
  },

  // S-14 Help & Contact
  help() {
    return header('Help & Contact', true) +
      `<h3>FAQs</h3><p>How long can I reserve? Up to ${DAILY_LIMIT} hours a day.</p><p>How many books can I borrow? ${BORROW_LIMIT} at once.</p>
       <h3>Contact the library</h3><p>Front desk · Open 08:00 – 20:00</p>` +
      (ui.reporting
        ? `<form id="report" novalidate style="display:flex;flex-direction:column;gap:12px">
             <label class="field">What went wrong?<textarea name="problem" maxlength="300"></textarea><span class="caption" id="report-hint">At least 10 characters.</span></label>
             <button class="btn primary" type="submit">Send report</button></form>`
        : button('Report a problem', 'report', 'primary', ui.reportSent ? 'disabled' : ''));
  },
};

function dueText(due) {
  const n = daysLeft(due);
  const day = new Date(due).toLocaleDateString('en-GB', { weekday: 'short' });
  return n <= 2 ? `Due ${day} ${shortDate(due)} · ${n < 0 ? 'overdue' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}` : `Due ${shortDate(due)}`;
}

function loggedOutCard() {
  return `<div class="card"><h3>You're not logged in</h3><p class="caption" style="margin-top:8px">Log in to reserve spaces and borrow books.</p></div>` +
    button('Log In', 'nav', 'primary', 'data-to="login"');
}

// Only the results are redrawn while typing, so the search box keeps focus
function bookResults() {
  if (loading) return loader('Loading books...');
  if (demo.netError) return errorBlock("Couldn't load books");
  const q = ui.query.trim().toLowerCase();
  const found = BOOKS.filter(b => (q ? (b.title + ' ' + b.author).toLowerCase().includes(q) : b.listed !== false) &&
    (ui.category === 'All' || b.category === ui.category));
  if (!found.length) {
    return emptyBlock('search_off', 'No books found',
      q ? `No books found for '${esc(ui.query.trim())}'. Check the spelling or try another title or author.` : `There are no ${ui.category} books yet.`,
      button('Clear Search', 'clear', 'secondary'));
  }
  return found.map(b => freeCopies(b) > 0
    ? bookCard(b, `${freeCopies(b)} of ${b.copies} copies available`, 'ok')
    : bookCard(b, `All ${b.copies} copies issued`, 'wait')).join('');
}

// ---------------------------------------------------------------- Rendering
const TABS = [['home', 'Home', 'home'], ['map', 'Study Spaces', 'event_seat'], ['books', 'Books', 'menu_book'], ['library', 'My Library', 'bookmarks'], ['account', 'Account', 'person']];
// Which tab is highlighted on each screen. Screens not listed have no tab bar.
const TAB_OF = { home: 'home', quick: 'home', confirmed: 'home', map: 'map', reserve: 'map', reservations: 'map', books: 'books', book: 'books', waitlist: 'books', library: 'library', account: 'account' };

function render() {
  let { name, id } = route();
  if (!screens[name]) name = 'home';
  const scroll = screenEl.scrollTop;
  const needsData = !['welcome', 'login', 'signup', 'account', 'settings', 'help'].includes(name);
  const noData = DB_ON && !state.catalog;      // nothing has arrived from the database yet
  const title = () => header(TABS.find(t => t[0] === TAB_OF[name])[1]);
  if (needsData && (demo.serverError || (dbDown && !offline()))) {
    screenEl.innerHTML = title() + serverError();
  } else if (needsData && noData) {
    screenEl.innerHTML = title() + loader('Connecting to the library...');
  } else {
    screenEl.innerHTML = screens[name](id);
    // Home places the offline banner itself; other screens get it under the title
    const title = screenEl.querySelector(':scope > header');
    if (offline() && name !== 'home' && title) title.insertAdjacentHTML('afterend', offlineBanner());
  }
  screenEl.scrollTop = scroll;
  tabsEl.hidden = !TAB_OF[name];
  tabsEl.innerHTML = TABS.map(([to, label, ic]) => {
    const on = TAB_OF[name] === to;
    return `<button data-do="nav" data-to="${to}" ${on ? 'aria-current="page"' : ''}><span class="pill">${icon(on ? ic + '_fill' : ic)}</span>${label}</button>`;
  }).join('');
}

let toastTimer, toastShownAt = 0;
function toast(text, undo) {
  clearTimeout(toastTimer);
  toastShownAt = Date.now();
  toastEl.innerHTML = `<span>${text}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  toastEl.hidden = false;
  if (undo) toastEl.querySelector('button').onclick = async () => {
    toastEl.hidden = true;
    try { await undo(); } catch (e) { failed(e); return; }
    save(); render();
  };
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, undo ? 6000 : 3000);
}

// A confirmation dialog for risky actions
function confirmDialog({ title, text, keep, confirm, onConfirm, style = 'danger', icon: art }) {
  const opener = document.activeElement;
  dialogEl.innerHTML = `<div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="dt">${art ? `<div class="circle">${icon(art, 32)}</div>` : ''}<h2 id="dt">${title}</h2><p class="muted">${text}</p>
    <div class="actions"><button class="btn text" id="keep">${keep}</button><button class="btn ${style}" id="yes">${confirm}</button></div></div>`;
  dialogEl.hidden = false;
  const close = () => { dialogEl.hidden = true; screenEl.inert = tabsEl.inert = false; };
  screenEl.inert = tabsEl.inert = true;
  const keepBtn = dialogEl.querySelector('#keep');
  keepBtn.onclick = () => { close(); if (opener) opener.focus(); };
  dialogEl.querySelector('#yes').onclick = () => { close(); onConfirm(); };
  dialogEl.onkeydown = e => { if (e.key === 'Escape') keepBtn.click(); };
  keepBtn.focus();
}

// Runs an action while the button shows a spinner. "send" is the database call
// (skipped on mock data), "done" updates the screen, "onError" is optional.
function request(done, send, onError = failed) {
  if (offline() || demo.netError) { toast('No internet. Check your connection and try again.'); return; }
  ui.busy = true;
  render();
  const from = location.hash;
  setTimeout(async () => {
    let result;
    try { if (DB_ON && send) result = await send(); }
    catch (e) { ui.busy = false; onError(e); return; }
    ui.busy = false;
    if (location.hash !== from) { render(); return; }   // user left the screen
    done(result);
    save();
  }, DB_ON ? 0 : 700);
}

function sessionExpired() {
  const from = location.hash.replace('#/', '');
  const id = route().name === 'reserve' ? route().id : null;
  confirmDialog({
    icon: 'lock', title: "You've been logged out",
    text: `For your security, please log in again to finish ${id && space(id) ? 'reserving ' + space(id).name : 'what you were doing'}.`,
    keep: 'Cancel', confirm: 'Log In', style: 'primary',
    onConfirm: () => { ui.after = from; go('login'); },
  });
}

// Reserving, borrowing and joining need a signed-in user
function needLogin() {
  if (demo.expired) {                      // pretend the server ended the session
    setDemo('expired', false);
    if (DB_ON) forgetUser(); else state.loggedIn = false;
    save();
    sessionExpired();
    return true;
  }
  if (state.loggedIn) return false;
  ui.after = location.hash.replace('#/', '');
  go('login');
  return true;
}

function setDemo(key, value) {
  demo[key] = value;
  document.querySelector(`[data-demo="${key}"]`).checked = value;
}

function makeReservation(spaceId, time, day, newId) {
  const id = newId || Date.now();
  if (!DB_ON) state.reservations.push({ id, space: spaceId, day, start: time, hours: 1 });
  ui.slot = ui.selected = null;
  ui.slotError = ui.quickError = '';
  ui.quickSkip = [];
  go('confirmed/' + id);
}

const reserveOnServer = (spaceId, time, day, hours = 1) =>
  write('reserve_space', { p_space: spaceId, p_day: day, p_hour: parseInt(time, 10), p_hours: hours });

// Someone else booked the slot first
function slotWasTaken(s, time) {
  if (!s.taken.includes(time) && ui.day === 'Today') s.taken.push(time);
  const others = SLOTS.filter(t => t > time && !isTaken(s, ui.day, t)).slice(0, 2);
  ui.slotError = `Sorry, ${time}–${end(time)} was just taken. ` + (others.length
    ? `Pick another time: ${others.join(' or ')} ${others.length > 1 ? 'are' : 'is'} free.` : 'Try another space.');
  ui.slot = null;
  render();
}
function quickWasTaken(next) {
  ui.quickSkip.push(next.space.id);
  ui.quickError = `${next.space.name} was just taken. Here is the next free space.`;
  render();
}

// Rate a book (S-15): the Submit button stays disabled until a star is chosen
function rateDialog(id) {
  const words = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  let stars = state.myRatings[id] || 0;
  const close = () => { dialogEl.hidden = true; screenEl.inert = tabsEl.inert = false; };
  const draw = () => {
    dialogEl.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="dt"><h2 id="dt">Rate this book</h2>
      <p class="muted">${book(id).title}</p>
      <div class="stars">${[1, 2, 3, 4, 5].map(n => `<button class="${n <= stars ? 'on' : ''}" data-star="${n}" aria-label="${n} out of 5" aria-pressed="${n === stars}">${icon(n <= stars ? 'star_fill' : 'star', 40)}</button>`).join('')}</div>
      <p class="caption" aria-live="polite">${stars ? `${stars} out of 5 — ${words[stars - 1]}` : 'Tap a star to rate'}</p>
      <button class="btn primary" id="submit-rating" ${stars ? '' : 'disabled'}>Submit rating</button>
      <button class="btn text" id="cancel-rating">Cancel</button></div>`;
    dialogEl.querySelectorAll('[data-star]').forEach(b => b.onclick = () => {
      stars = Number(b.dataset.star); draw(); dialogEl.querySelector(`[data-star="${stars}"]`).focus();
    });
    dialogEl.querySelector('#cancel-rating').onclick = close;
    dialogEl.querySelector('#submit-rating').onclick = async () => {
      if (offline()) { close(); toast('No internet. Check your connection and try again.'); return; }
      close();
      try { if (DB_ON) await write('rate_book', { p_book: id, p_stars: stars }); else state.myRatings[id] = stars; }
      catch (e) { failed(e); return; }
      save(); render(); toast('Thanks, your rating is saved.');
    };
  };
  dialogEl.hidden = false;
  screenEl.inert = tabsEl.inert = true;
  dialogEl.onkeydown = e => { if (e.key === 'Escape') close(); };
  draw();
  dialogEl.querySelector('[data-star]').focus();
}

// ---------------------------------------------------------------- Actions (one per data-do value)
const actions = {
  nav: el => go(el.dataset.to),
  back,
  retry: () => { setDemo('netError', false); setDemo('serverError', false); dbDown = false; startLoading(); render(); refreshScreen(); },
  view: el => { ui.view = el.dataset.id; render(); },
  floor: () => { ui.floor = ui.floor === 1 ? 2 : 1; ui.selected = null; render(); },
  day: () => { ui.day = ui.day === 'Today' ? 'Tomorrow' : 'Today'; ui.selected = ui.slot = null; render(); },
  time: () => {
    const times = SLOTS.filter(t => !isPast(ui.day, t));
    ui.time = times[(times.indexOf(ui.time) + 1) % times.length];
    ui.selected = null; render();
  },
  power: () => { ui.power = !ui.power; ui.selected = null; render(); },
  select: el => { ui.selected = el.dataset.id; render(); screenEl.scrollTop = screenEl.scrollHeight; },
  jump: el => { ui.time = el.dataset.id; render(); },
  'to-reserve': el => { ui.slot = ui.time; ui.slotError = ''; go('reserve/' + el.dataset.id); },
  slot: el => { ui.slot = el.dataset.id; ui.slotError = ''; render(); },

  reserve: el => {
    if (needLogin()) return;
    const s = space(el.dataset.id);
    const time = ui.slot, day = ui.day;
    request(newId => {
      if (demo.slotTaken) { setDemo('slotTaken', false); slotWasTaken(s, time); }
      else makeReservation(s.id, time, day, newId);
    }, () => demo.slotTaken ? null : reserveOnServer(s.id, time, day),
    async e => {
      if (e.message !== 'SLOT_TAKEN') return failed(e);
      await refresh();
      slotWasTaken(space(s.id), time);
    });
  },

  quick: () => { ui.quickError = ''; ui.quickSkip = []; startLoading(); go('quick'); },
  'quick-confirm': () => {
    if (needLogin()) return;
    const next = nextFree(ui.quickSkip);
    if (hoursBooked('Today') >= DAILY_LIMIT) { toast(`You already have ${DAILY_LIMIT} hours booked today.`); return; }
    request(newId => {
      if (demo.slotTaken) { setDemo('slotTaken', false); quickWasTaken(next); }
      else makeReservation(next.space.id, next.time, 'Today', newId);
    }, () => demo.slotTaken ? null : reserveOnServer(next.space.id, next.time, 'Today'),
    async e => {
      if (e.message !== 'SLOT_TAKEN') return failed(e);
      await refresh();
      quickWasTaken(next);
    });
  },

  'ask-cancel': el => {
    const r = state.reservations.find(x => x.id === Number(el.dataset.id));
    confirmDialog({
      title: 'Cancel this reservation?',
      text: `${space(r.space).name} at ${r.start}–${end(r.start, r.hours)} will be freed for others`,
      keep: 'Keep it', confirm: 'Cancel Reservation',
      onConfirm: async () => {
        const index = state.reservations.indexOf(r);
        try {
          if (DB_ON) await write('cancel_reservation', { p_id: r.id });
          else state.reservations.splice(index, 1);
        } catch (e) { return failed(e); }
        save();
        go('reservations');
        toast('Reservation cancelled', () => DB_ON ? reserveOnServer(r.space, r.start, r.day, r.hours)
          : state.reservations.splice(index, 0, r));
      },
    });
  },

  category: el => { ui.category = el.dataset.id; render(); },
  clear: () => { ui.query = ''; ui.category = 'All'; render(); },
  'open-book': el => { startLoading(); go('book/' + el.dataset.id); },
  borrow: el => {
    if (needLogin()) return;
    const id = el.dataset.id;
    request(() => {
      if (!DB_ON) state.loans.push({ book: id, due: daysFromNow(14).toISOString(), fresh: true });
      render();
      toast(`Borrowed. Due ${shortDate(daysFromNow(14))}.`);
    }, () => write('borrow_book', { p_book: id }));
  },
  join: el => {
    if (needLogin()) return;
    const id = el.dataset.id;
    request(() => {
      if (!DB_ON) state.waitlist.push({ book: id, position: 2 });
      go('waitlist/' + id);
    }, () => write('join_waitlist', { p_book: id }));
  },
  leave: async el => {
    const id = el.dataset.id;
    const entry = state.waitlist.find(w => w.book === id);
    try {
      if (DB_ON) await write('leave_waitlist', { p_book: id });
      else state.waitlist.splice(state.waitlist.indexOf(entry), 1);
    } catch (e) { return failed(e); }
    save(); render();
    toast('You left the waitlist', () => DB_ON ? write('join_waitlist', { p_book: id }) : state.waitlist.push(entry));
  },
  'notify-on': () => {
    if (demo.denied) { ui.askedNotify = true; render(); toast('Notifications are blocked in your phone settings.'); return; }
    changeSetting('waitlist', true, 'Waitlist alerts are on');
  },

  'ask-logout': () => confirmDialog({
    title: 'Log out?', text: 'You will need your university email and password to log in again.',
    keep: 'Stay logged in', confirm: 'Log out',
    onConfirm: async () => {
      if (DB_ON) {
        try { await rpc('log_out', { p_token: state.token }); } catch (e) { console.warn(e); }
        forgetUser();
        await refresh();
      } else state.loggedIn = false;
      save(); render();
    },
  }),
  eye: () => { ui.show = !ui.show; render(); },
  later: () => toast('Not available yet. Please visit the front desk.'),
  toggle: el => {
    if (DB_ON && needLogin()) return;
    changeSetting(el.dataset.id, !state.settings[el.dataset.id], 'Settings saved');
  },
  report: () => { if (DB_ON && needLogin()) return; ui.reporting = true; render(); screenEl.querySelector('textarea').focus(); },
  none: () => {},
  rate: el => { if (!needLogin()) rateDialog(el.dataset.id); },
  reconnect: () => {
    if (!navigator.onLine) { toast('Still offline. Check your connection.'); return; }
    setDemo('offline', false); startLoading(); render();
  },
  'server-home': () => { setDemo('serverError', false); go('home'); },
  'next-slide': () => { if (ui.slide < 2) { ui.slide++; render(); } else actions['finish-welcome'](); },
  'finish-welcome': () => { state.onboarded = true; save(); location.replace('#/home'); },
};

async function changeSetting(key, on, message) {
  try { if (DB_ON) await write('save_setting', { p_key: key, p_on: on }); }
  catch (e) { return failed(e); }
  state.settings[key] = on;
  save(); render(); toast(message);
}

// ---------------------------------------------------------------- Events
document.getElementById('phone').addEventListener('click', e => {
  const el = e.target.closest('[data-do]');
  if (el && !el.disabled) actions[el.dataset.do](el);
});

screenEl.addEventListener('input', e => {
  if (e.target.id === 'q') {
    ui.query = e.target.value;
    document.getElementById('results').innerHTML = bookResults();
  }
  if (e.target.name === 'email') ui.email = e.target.value;
  if (e.target.name === 'password') ui.password = e.target.value;
  if (e.target.name === 'name') ui.name = e.target.value;
});

// Where to go after logging in or creating an account
function signedIn() {
  const target = ui.after || 'home';
  ui.after = null; ui.password = ''; ui.name = '';
  location.replace('#/' + target);
}

// Gets a session token from the database and loads that user's data
async function startSession(name, args) {
  state.token = await rpc(name, args);
  await refresh();
}

screenEl.addEventListener('submit', async e => {
  e.preventDefault();
  if (ui.busy) return;

  if (e.target.id === 'report') {
    const problem = e.target.problem.value.trim();
    if (problem.length < 10) {
      const hint = document.getElementById('report-hint');
      hint.textContent = 'Please describe the problem in at least 10 characters.';
      hint.style.color = 'var(--error)';
      e.target.querySelector('label').classList.add('invalid');
      return;
    }
    try { if (DB_ON) await write('send_report', { p_problem: problem }); }
    catch (err) { return failed(err); }
    ui.reporting = false; ui.reportSent = true;
    render();
    toast('Thanks. The library team will check it today.');
    return;
  }

  const email = ui.email.trim().toLowerCase();

  if (e.target.id === 'signup') {
    ui.signupError = ui.name.trim().length < 2 ? 'Enter your name.'
      : !/^f\d{6}@cfd\.nu\.edu\.pk$/.test(email) ? 'Enter your university email, f2XXXXX@cfd.nu.edu.pk.'
      : ui.password.length < 8 ? 'Use a password of at least 8 characters.' : '';
    if (ui.signupError) { render(); return; }
    request(signedIn,
      () => startSession('sign_up', { p_name: ui.name, p_email: email, p_password: ui.password }),
      err => { ui.signupError = err instanceof TypeError ? 'No internet. Check your connection and try again.' : err.message; render(); });
    return;
  }

  // Log in validation
  const errors = {};
  if (!/^f\d{6}@cfd\.nu\.edu\.pk$/.test(email)) errors.email = 'Enter your university email, f2XXXXX@cfd.nu.edu.pk.';
  if (ui.password.length < 8) errors.password = 'Enter your password. It has at least 8 characters.';
  ui.loginError = errors;
  if (Object.keys(errors).length) { render(); return; }
  request(() => {
    if (!DB_ON) {
      if (email !== USER.email || ui.password !== USER.password) {
        ui.loginError = { password: 'Email or password is wrong. Try again or contact the library.' };
        render();
        return;
      }
      state.loggedIn = true;
    }
    signedIn();
  }, () => startSession('log_in', { p_email: email, p_password: ui.password }),
  err => { ui.loginError = { password: err instanceof TypeError ? 'No internet. Check your connection and try again.' : esc(err.message) }; render(); });
});

window.addEventListener('hashchange', () => {
  // Remember that we moved inside the app, so Back stays inside it
  history.replaceState({ inside: true }, '');
  // keep a message that was shown together with this screen change
  if (Date.now() - toastShownAt > 200) toastEl.hidden = true;
  dialogEl.hidden = true;
  screenEl.inert = tabsEl.inert = false;
  ui.busy = false; ui.loginError = {}; ui.signupError = ''; ui.reporting = false; ui.reportSent = false;
  if (['books', 'map', 'library', 'reservations'].includes(route().name)) startLoading();
  screenEl.scrollTop = 0;
  render();
  screenEl.scrollTop = 0;
  if (DB_ON && !['welcome', 'login', 'signup', 'help'].includes(route().name)) refreshScreen();
});

document.getElementById('demo').addEventListener('change', e => {
  if (e.target.dataset.demo === 'offline' && e.target.checked) state.syncedAt = clock();
  demo[e.target.dataset.demo] = e.target.checked;
  render();
});
document.getElementById('reset').onclick = () => {
  // with a database this clears only this browser; run "select reset_demo();" for the data
  try { localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
  location.hash = '/home';
  location.reload();
};

window.addEventListener('online', () => { render(); refreshScreen(); });
window.addEventListener('offline', () => render());
if (!DB_ON && !offline()) { state.syncedAt = clock(); save(); }

if (!state.onboarded) location.replace('#/welcome');
render();
if (DB_ON) refreshScreen();
