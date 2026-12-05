# Library Management and Resource Reservation System

Front end for CS3014 (Applied Human Computer Science), Phase 4. Plain HTML, CSS and JavaScript. There is no back end: all data is mock data saved in the browser.

## Run it
Open the WEBAPP on your browser.
Add the browser as a home app icon.
Done.

1. Download or clone this repository.
2. Open `index.html` in Chrome, Edge or Firefox.

Optional local server: `python -m http.server 8000`, then open http://localhost:8000

## Test login
You start already logged in. After "Log out", use:

- Email: `f240546@cfd.nu.edu.pk`
- Password: `library123`

This is a mock account checked in the browser. It is not real security.

## Demo controls
The "Demo controls" box (beside the phone, or top right on a small screen) is not part of the design. It switches on states that are hard to cause by hand: loading error, no internet, server error, all spaces taken, slot just taken, session expired, notification permission denied and empty lists. "Reset app data" starts again, including onboarding.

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
| `js/data.js` | Mock spaces, books, user and starting data |
| `js/app.js` | Screens, navigation, validation and states |
| `js/icons.js` | Icon paths |

## Who built what
| Member | Work |
|---|---|
| Sania | Design |
| Areeba | Overall reports |
| Mujtaba | Application (Section 7), requirements coverage and usability targets (Section 8) |

## AI use
The code was written with Claude (Anthropic), an AI coding tool. See Section 1 of the report.

## Credits
- Font: Plus Jakarta Sans (Google Fonts, SIL Open Font License)
- Icons: Material Symbols Rounded (Google, Apache License 2.0)
