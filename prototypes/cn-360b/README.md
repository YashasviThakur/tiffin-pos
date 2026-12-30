# CN-360B · Staff 09

Run `npm run staff` at the repository root and open http://localhost:4793/. The [preview](preview.html) keeps the LAN phone and tablet dimensions with Phone and Desktop labels. Edit [index.html](index.html) directly and refresh. You can also open that file offline. It is a single self-contained file, separate from the Tiffin server and database.

| Demo role | PIN | Starting screen |
| --- | --- | --- |
| Owner | 1212 | Daily overview, sales, dues and stock alerts |
| Staff | 0000 | Tables, takeaway and the service queue |

## Phone view in this version

- Takeaway sits above the table cards. Cards use soft status tints with no amber, and keep their animations.
- Header: Back on the left; Home and an expandable account menu (switch staff, lock) on the right. Sheets have their own Back button.
- Choosing who serves is one tap on a staff card.
- Kitchen tickets sit in a grid with a live preparing timer, which turns rose after 15 minutes.
- The reservation alert is a small notice above the bottom bar.
- Bill lines show serial number, item, quantity and price. Hold-to-pay is one second.
- **Policy change:** staff approve a no-charge (NC) bill by sliding, with no owner PIN. The owner sees a notice afterwards.

## Desktop table view

- All eight tables fit on screen in portrait and landscape.
- Service queue cards show their items and actions without expanding.
- The folded side bar lists waiting orders as buttons named with the table and status.

All payments and PIN checks are simulated. The browser stores demo changes under the key `cn360b-counter-06`, so notices reach the owner only in the same browser. Use fictional data only.

The CSS and JavaScript in `src/` are reference snapshots. The browser runs the inline code in `index.html`. The PINs are for this simulated practice app only.
