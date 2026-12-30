# CN-360B · Staff 09

Open [index.html](index.html) in a modern browser. It is a single self-contained file, separate from the Tiffin server and database.

| Demo role | PIN | Starting screen |
| --- | --- | --- |
| Owner | 1212 | Daily overview, sales, dues and stock alerts |
| Staff | 0001 | Tables, takeaway and the service queue |

## Phone view in this version

- Takeaway sits above the table cards. Cards use soft status tints with no amber, and keep their animations.
- Header: Back on the left; Home and an expandable account menu (switch staff, lock) on the right. Sheets have their own Back button.
- Choosing who serves is one tap on a staff card.
- Kitchen tickets sit in a grid with a live preparing timer, which turns rose after 15 minutes.
- The reservation alert is a small notice above the bottom bar.
- Bill lines show serial number, item, quantity and price. Hold-to-pay is one second.
- **Policy change:** staff approve a no-charge (NC) bill by sliding, with no owner PIN. The owner sees a notice afterwards.

All payments and PIN checks are simulated. The browser stores demo changes under the key `cn360b-counter-06`, so notices reach the owner only in the same browser. Use fictional data only.

`src/` holds the Staff 09 layer on its own for review. It is already built into `index.html`.
