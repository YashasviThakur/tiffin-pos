# CN-360B · Staff 09

Open [index.html](index.html) in a modern browser. It is a single self-contained file, separate from the Tiffin server and database.

| Demo role | Password | Starting screen |
| --- | --- | --- |
| Owner | 0002 | Daily overview, sales, dues and stock alerts |
| Staff | 0001 | Tables, takeaway and the service queue |

## Phone view in this version

- Takeaway sits above the table cards. Cards use soft status tints with no amber, and keep their animations.
- Header: Back on the left; Home and an expandable account menu (switch staff, lock) on the right. Sheets have their own Back button.
- Choosing who serves is one tap on a staff card.
- Kitchen tickets sit in a grid with a live preparing timer, which turns rose after 15 minutes.
- The reservation alert is a small notice above the bottom bar.
- Bill lines show serial number, item, quantity and price. Hold-to-pay is one second.
- **Policy change:** staff approve a no-charge (NC) bill by sliding, with no owner PIN. The owner sees a notice afterwards.

## Tablet table view

- All eight tables fit on screen in portrait and landscape.
- Service queue cards show their items and actions without expanding.
- The folded side bar lists waiting orders as buttons named with the table and status.

Passwords show on the sign-in screen. All payments and sign-ins are simulated. The browser stores demo changes under the key `cn360b-counter-06`, so notices reach the owner only in the same browser. Use fictional data only.

`project/` holds the full source, tests and the locked staff copy (`project/locked/staff-09`). From `project/`, build with `node work/build9.cjs`; tests need `playwright-core` and Chrome. The LAN server also needs your own `work/lan-auth.json`, which is not published.
