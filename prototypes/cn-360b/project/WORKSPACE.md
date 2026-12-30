# CN-360B • Kaffa House

Use E:\CN-360B as the working project while Jet1TB is connected. The original Documents copy is a backup. Run project commands from this folder.

## LAN preview

Open http://192.168.1.7:3608/ on the same trusted Wi-Fi. The access screen is separate from the demo staff and owner sign-ins. Sessions expire after eight hours or when the server restarts. Keep real customer and staff details out of this HTTP demo. Orders and settings are browser-local and do not sync between devices. The old file URL and LAN address have separate browser storage.

Start-LAN.cmd launches the server in its own window after a reboot. Keep it running while testing. Stop-LAN.cmd stops this project's server before you disconnect the drive. The server binds only to 192.168.1.7 on Wi-Fi, subnet 192.168.1.0/24. If the PC's Wi-Fi address changes, update the host address and subnet checks before restarting.

## Build and preview

Edit work/preview7.html for the Phone/Tablet frame and copy it to outputs/CN-360B-iPhone.html. Edit work/service8.js, sale8.js, kitchen8.js, payment8.js and their stylesheets and build from the project root with node work/build8.cjs --publish. The build reads work/staff07-base.html as its base. The server reads outputs/CN-360B-iPhone.html and outputs/CN-360B-Staff.html from disk at each request. Refresh the browser after rebuilding. Only these pages are published. Do not publish work/lan-auth.json.

The repository in work/Tiffin and historical design files were included in the transfer.

## Latest build: Staff 09 (30 Dec 2026)

Build with `node work/build9.cjs --publish` (runs build8, then adds work/ui9.js and ui9.css). Running build8 with --publish would put Staff 08 back. Check with `node work/qa9.cjs`; qa8.cjs and extra8.cjs describe the Staff 08 screens. Staff approve NC by sliding, without an owner PIN. The Staff 08 copy is in backup/staff08.
