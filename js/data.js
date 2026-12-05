/* Mock data. There is no back end yet, so everything starts from here
   and changes are saved in the browser (localStorage). */

const USER = { name: 'Ayesha Malik', email: 'f240546@cfd.nu.edu.pk', password: 'library123' };

const SLOTS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'];
const PAST_SLOTS = ['08:00'];          // already over today in this mock timetable
const NOW_SLOT = '10:00';              // the "current" hour in this mock timetable
const DAILY_LIMIT = 2;                 // hours of reservations per day
const BORROW_LIMIT = 3;                // books at once
const PCS_FREE = 8;                    // PCs are counted only, not reservable

// taken: slots already booked by other students (today)
const SPACES = [
  { id: 'C1', name: 'Cubicle 1', floor: 1, type: 'cubicle', feature: 'Power outlet', taken: ['12:00'] },
  { id: 'C2', name: 'Cubicle 2', floor: 1, type: 'cubicle', feature: 'Power outlet', taken: ['12:00'] },
  { id: 'C3', name: 'Cubicle 3', floor: 1, type: 'cubicle', feature: 'Power outlet', taken: ['11:00'] },
  { id: 'C4', name: 'Cubicle 4', floor: 1, type: 'cubicle', feature: 'Power outlet', taken: ['09:00', '12:00'] },
  { id: 'C5', name: 'Cubicle 5', floor: 1, type: 'cubicle', feature: '', taken: ['09:00', '10:00'] },
  { id: 'C6', name: 'Cubicle 6', floor: 1, type: 'cubicle', feature: 'Power outlet', taken: ['13:00'] },
  { id: 'R1', name: 'Room R1', floor: 1, type: 'room', feature: 'Power outlet', taken: ['10:00', '11:00'] },
  { id: 'C7', name: 'Cubicle 7', floor: 2, type: 'cubicle', feature: 'Power outlet', taken: ['09:00'] },
  { id: 'C8', name: 'Cubicle 8', floor: 2, type: 'cubicle', feature: 'Power outlet', taken: ['10:00'] },
  { id: 'R2', name: 'Room R2', floor: 2, type: 'room', feature: 'Screen', taken: ['11:00'] },
  { id: 'R3', name: 'Room R3', floor: 2, type: 'room', feature: 'Screen', taken: ['09:00'] },
];

// listed: false means the book only shows up in search or "Related books"
const BOOKS = [
  { id: 'db', short: 'DB', title: 'Fundamentals of Database Systems', author: 'Elmasri, Navathe', category: 'Computer Science', copies: 5, free: 2, rating: 4.5, ratings: 24, about: 'A complete introduction to database design, SQL and the relational model.' },
  { id: 'dui', short: 'DUI', title: 'Designing the User Interface', author: 'Shneiderman et al.', category: 'Computer Science', copies: 3, free: 0, rating: 4.3, ratings: 18, about: 'A practical guide to designing usable interfaces, covering the Eight Golden Rules, user research and evaluation.' },
  { id: 'os', short: 'OS', title: 'Operating System Concepts', author: 'Silberschatz et al.', category: 'Computer Science', copies: 4, free: 3, rating: 4.4, ratings: 31, about: 'Processes, memory, storage and security in modern operating systems.' },
  { id: 'cn', short: 'CN', title: 'Computer Networking', author: 'Kurose, Ross', category: 'Computer Science', copies: 3, free: 1, rating: 4.6, ratings: 22, about: 'A top-down approach to how the internet works.' },
  { id: 'ia', short: 'IA', title: 'Introduction to Algorithms', author: 'Cormen et al.', category: 'Computer Science', copies: 2, free: 0, rating: 4.7, ratings: 40, about: 'The standard reference on algorithms and data structures.', listed: false },
  { id: 'id', short: 'ID', title: 'Interaction Design', author: 'Preece, Rogers, Sharp', category: 'Computer Science', copies: 2, free: 2, rating: 4.2, ratings: 11, about: 'Beyond human-computer interaction: designing interactive products.', listed: false },
  { id: 'dmmt', short: 'DM', title: "Don't Make Me Think", author: 'Steve Krug', category: 'Computer Science', copies: 2, free: 1, rating: 4.5, ratings: 15, about: 'A common-sense approach to web usability.', listed: false },
  { id: 'af', short: 'AF', title: 'About Face', author: 'Cooper et al.', category: 'Computer Science', copies: 1, free: 1, rating: 4.1, ratings: 8, about: 'The essentials of interaction design.', listed: false },
];
const RELATED = ['id', 'dmmt', 'af'];

// Dates are worked out from today so the demo never shows a wrong weekday.
function daysFromNow(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}

function startingState() {
  return {
    loggedIn: true,
    onboarded: false,
    myRatings: {},         // book id -> stars the user gave
    syncedAt: '',          // last time we were online
    reservations: [
      { id: 1, space: 'C2', day: 'Today', start: '10:00', hours: 1 },
      { id: 2, space: 'R3', day: 'Tomorrow', start: '13:00', hours: 2 },
    ],
    loans: [
      { book: 'db', due: daysFromNow(2).toISOString() },
      { book: 'os', due: daysFromNow(8).toISOString() },
    ],
    waitlist: [{ book: 'ia', position: 2 }],
    settings: { waitlist: true, due: true },
  };
}
