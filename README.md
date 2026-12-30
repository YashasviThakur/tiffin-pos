# Tiffin POS

A point of sale system for one restaurant, or several outlets reporting to a head office. One computer at the counter runs it. Phones, tablets and TVs on the same Wi-Fi open it in a browser. It keeps working when the internet is down.

## Install

You need [Node.js](https://nodejs.org) 24 or newer.

```powershell
npm install
```

## Try it with sample data

```powershell
npm run demo
```

Open http://localhost:4790. The sample accounts and their PINs are listed at the top of `seed.js`. Sample data lives in `data/demo/`, apart from your real data.

## Use it for real

```powershell
npm start
```

1. Before the first start, put `TIFFIN_OWNER_PIN` and `TIFFIN_STAFF_PIN` on separate lines in the ignored `.env` file using `NAME=value`. Choose distinct four-digit values for the counter. Start the server and open http://localhost:4790.
2. Under **Menu**, add sections and items. Under **Manage**, add sizes, add-ons and tables.
3. Under **Settings**, fill in the restaurant name, address, GSTIN and UPI ID.
4. On other devices, open `http://<counter computer's IP>:4790`. `ipconfig` shows the IP. When Windows asks about Node.js, allow it on private networks only.

Enter menu prices **without tax**. Tiffin adds CGST and SGST on top and rounds the bill to the rupee.

## Staff 09 preview

Run `npm run staff` and open http://localhost:4793/ for the standalone LAN design. See the [editing notes](prototypes/cn-360b/README.md). For the SQLite practice counter with the 403-item menu, run `npm run preview:kaffa`. Both demos use fictional data.

## Kaffa House

`node kaffa/setup.js` loads the café's details, its 403-item menu and 8 tables into a new database. `npm start` provisions the Owner and Staff accounts. Prices are loaded with 0% GST, matching the café's prototype; confirm that before billing. The vegetarian marks were guessed from dish names, so check every one under Menu. Pancakes, some burgers and a few other unclear dishes are marked non-veg.

## What it does

- Dine in, takeaway and delivery billing, with phone orders marked as such and a guest count per table.
- Sizes, add-ons, item photos, discounts, and delivery, packing or service charges.
- Split payment by cash, card, UPI, wallet or points, with loyalty and e-bills.
- Kitchen screen with ticket timers and a history of what was served, printed tickets, rider assignment and delivery status.
- An Orders screen with every bill of a day, filtered by how it was paid, and a Takeaway counter for packed orders.
- A pantry list that drops with each sale from recipes, with what has run out or needs buying at the top, shelf counts, purchase orders, vendor bills and what you still owe.
- Menu switches to take a dish or a whole section off, a serial code for every item, and CSV export and import.
- A customer dashboard, with one payment clearing a customer's oldest bills first.
- Table bookings with pre-orders, customer feedback, expenses, reports and an audit log.
- A table board with timers and a service queue, and an overview of the day for the owner. **Advanced view** shows collections, payment mix, busy hours, top sellers, profit and loss and table turnover for today, 7 days, 30 days or the month. The owner also gets charts under Tables, Kitchen and Orders.
- Bills on a customer's account, collected later in parts, and no-charge bills that need the owner.
- A cash count at the end of each shift, and ledgers for cash, UPI, card and dues. Bills on account earn no loyalty points.
  The Tally export holds sales only, so record collections of dues in Tally by hand.

## Screens

| Address | Used by |
|---|---|
| `/` | Staff: billing, waiter orders, kitchen, deliveries, stock, reports, settings |
| `/order` | Customers, through the table QR code (Manage, Tables, QR) |
| `/kiosk` | A self-order kiosk |
| `/tokens` | A TV showing which token numbers are ready |
| `/board` | A TV menu board |
| `/site` | Your restaurant page with menu and table booking |

Orders from customers wait on the billing screen until staff accept them.

There are two sign-in accounts: Owner and Staff. Staff takes orders, bills, works the kitchen queue, manages stock, collects dues and counts the drawer. The owner also has reports, analytics, settings and audit access. A completely free bill needs the owner's PIN. Discounts short of that are not capped; each one is in the audit log. Only the owner can cancel a saved bill, a reason is required, and the cancelled bill stays on record. A table with a running order has to be billed or voided before an older bill from it can be cancelled.

The first startup configured with the two PINs migrates existing sign-ins to these two accounts and signs out existing sessions. Previous operator rows remain inactive so old orders retain their operator IDs. This migration runs once; restarting does not reset PIN hashes or revoke new sessions. Additional accounts cannot be created through the API. The generic setup path is retained for integration fixtures through `createApp(file, { serviceAccounts: false })`.

Five wrong PINs lock that account on that device for a minute, and each further miss doubles the wait, up to an hour. Twenty wrong PINs on one account from any mix of devices lock it everywhere except the counter computer. Restarting the server clears the locks.

If you put your own HTTPS proxy on the counter computer, start Tiffin with `TRUST_PROXY=1` and have the proxy set `X-Forwarded-For`. Without it every device looks like the same one, and one person's wrong PINs lock out everyone.

## QR codes and e-bills

If someone outside the restaurant has a photo of a table's code, press **New code** on that table under **Manage** and print the new one. The old code stops working.

They use this computer's Wi-Fi address, so customers can open them only while on your Wi-Fi. If the address picked is wrong (the QR dialog shows it), or you publish the server on the internet, set the right one under **Settings**.

## Printing

Bills, kitchen tickets and cancel slips print through the browser, sized for 80 mm thermal paper, on the device that sent the order. Waiter accounts do not print, so their orders appear on the kitchen screen. If your kitchen works only from paper, take orders at the counter. Set the receipt printer as the default printer. To skip the print dialog, start Chrome with `--kiosk-printing`.

## Backups

A copy of the database is written to `data/backups/` once a day and the last 14 are kept. Copy them to another device or drive. To restore, stop the server, replace `data/tiffin.db` with a backup, delete `tiffin.db-wal` and `tiffin.db-shm` if present, and start again. **Settings** shows whether the last backup worked. A backup holds customer numbers, the API keys and the PIN hashes, so keep the copies private.

## Menu as a spreadsheet

**Menu** → **Export CSV** gives one line per item. Change prices or names in a spreadsheet, or add lines with an empty id for new items, then **Import CSV**. A preview lists every change first. Renames have to be ticked, price changes of more than 25% are marked, and a file with a bad line changes nothing. A blank cell leaves that value as it is, and items left out of the file are not touched. Sizes and add-ons are not in the file.

## AI debrief

On the owner's Overview, **Review now** puts what to buy soon first, then anything waiting on someone: a late kitchen order, a delivery with no rider, a booking.

The **AI debrief** card is worked out on your computer from your records, and no AI is involved. On the Overview screen the owner can press **Ask Claude** for three written sentences. That sends today's totals, the six-day average and the names of today's best sellers to Claude. No customer names, phone numbers or notes are sent. Each press is billed to your Anthropic account, and it needs the same sign-in as below.

## Ask your data (optional)

The owner can type a question on the Reports screen, such as "which dish sold most last weekend?". It needs internet and an Anthropic sign-in on the counter computer, and each question is billed to that account.

```powershell
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Your question and the table layout are sent to Claude, which writes a database query. The query runs on your computer and its results are not sent back. It uses Claude Opus 5.6, which keeps request data for 30 days. If that model declines a question, Anthropic's server-side fallback passes it to another Claude model.

## Several outlets

On the head office server, set **Head office only: key outlets must send** in Settings (16 characters or more). On each outlet, set its code, the head office address and the same key. Bills and cancellations are sent every minute, and unsent ones go when the connection returns. Head office sees them under Reports, Outlets.

The server speaks plain HTTP. If head office is reached over the internet, put it behind HTTPS (a reverse proxy such as Caddy).

## For other software

Set an API key in Settings and send it in the `x-api-key` header. There are two: one for software that sends orders (menu and orders), and a separate one for software that reads reports. Give a website only the first.

| Request | What it does |
|---|---|
| `GET /api/v1/menu` | The menu |
| `POST /api/v1/orders` | Adds an order for staff to accept: `{"name":"","phone":"","type":"delivery","lines":[{"item_id":1,"qty":1}]}` |
| `GET /api/v1/report/bills?from=2026-12-01&to=2026-12-31` | Any report by name |

Accounting export: every report downloads as CSV, and sales download as Tally XML.

## Before you rely on it

- PINs cross your Wi-Fi unencrypted. Table QR ordering puts customers' phones on a network that reaches this server, so either use HTTPS or leave QR ordering off.
- Check the bill format with your accountant. It has no HSN codes and no FSSAI number.
- The Tally XML has not been imported into Tally yet.
- WhatsApp buttons open WhatsApp with the message filled in. Nothing is sent automatically.
- UPI shows a payment QR code. Staff check their phone for the money, since Tiffin cannot.

Not included:

- Swiggy, Zomato and other delivery apps (ONDC, Uber Eats, Magicpin).
- Things that need an account with another company: payment gateways, card terminals, GST e-invoicing, SAP, automated WhatsApp campaigns.
- A central menu pushed to outlets. Head office receives bills only.
- Reading vendor invoices from a photo, and opening a cash drawer from the software.
- Payroll, staff task management and retail billing, which Petpooja sells as separate products.

## Fonts

Headings use Lora and everything else uses Manrope. Both are in `public/fonts/` under the SIL Open Font License, with the licence text beside them.

## Tests

```powershell
npm test
```
