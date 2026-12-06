# Library Management and Resource Reservation System

Front end for CS3014 (Applied Human Computer Science), Phase 4. Plain HTML, CSS and JavaScript, with a Supabase (Postgres) database as the back end. Supabase Auth is not used: accounts, password hashing and sessions are our own tables and functions in `supabase/schema.sql`.

If `js/config.js` is empty the app runs on mock data saved in the browser instead.

## Run it
No installation or build step.

1. Download or clone this repository.
2. Open `index.html` in Chrome, Edge or Firefox.

Optional local server: `python -m http.server 8000`, then open http://localhost:8000

## Back end (Supabase)
1. Create a project at supabase.com.
2. SQL Editor > New query > paste all of `supabase/schema.sql` > Run. (Running it again resets all data.)
3. Project Settings > API: copy the Project URL and the **publishable** key into `js/config.js`. Never use the secret / service_role key.
4. Open `index.html`.

The app never reads tables directly. Row level security blocks the public key from every table, and it can only call 12 functions (`log_in`, `sign_up`, `reserve_space`, `borrow_book`, ...). Passwords are hashed with bcrypt, each function checks a session token, and the server enforces the 2 hours a day and 3 book limits. Before recording the demo, run `select reset_demo();` in the SQL Editor to restore the demo account.

## Test login
With the database you start logged out. Log in with:

- Email: `f240546@cfd.nu.edu.pk`
- Password: `library123`

You can also create your own account (email must look like `f######@cfd.nu.edu.pk`). Without a database this is a mock account checked in the browser.

## Demo controls
The "Demo controls" box (beside the phone, or top right on a small screen) is not part of the design. It switches on states that are hard to cause by hand: loading error, no internet, server error, all spaces taken, slot just taken, session expired, notification permission denied and empty lists. "Reset app data" clears this browser and starts again, including onboarding.

## Core flows
- **T1 Reserve a space:** Study Spaces → tap a free cubicle → Reserve → choose time → Reserve → Confirmed.
- **T2 Get a book:** Books → Designing the User Interface → Join Waitlist → View My Library.
- **Quick Reserve:** Home → Quick Reserve → Confirm.

## Rules
- Up to 2 hours of reservations a day.
- Up to 3 borrowed books at once.
- Email must look like `f######@cfd.nu.edu.pk`; password at least 8 characters.

## Files
| File | Contents |
|---|---|
| `index.html` | Page frame and demo controls |
| `css/styles.css` | Design tokens and components |
| `js/data.js` | Mock data (used when no database is set) |
| `js/config.js` | Supabase URL and publishable key |
| `js/db.js` | Calls to the database functions |
| `supabase/schema.sql` | Tables, security rules and functions |
| `js/app.js` | Screens, navigation, validation and states |
| `js/icons.js` | Icon paths |

## Who built what
| Member | Work |
|---|---|
| Sania | Application (Section 7), requirements coverage and usability targets (Section 8) |
| Areeba | TODO |
| TODO third member | TODO |

## AI use
The code was written with Claude (Anthropic), an AI coding tool. See Section 1 of the report.

## Credits
- Font: Plus Jakarta Sans (Google Fonts, SIL Open Font License)
- Icons: Material Symbols Rounded (Google, Apache License 2.0)
