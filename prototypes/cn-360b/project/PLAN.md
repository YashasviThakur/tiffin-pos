# CN-360B: plan of action

Written 30 Dec 2026. Status: step 1 done, staff side locked.

## The rule

All work is saved in `E:\CN-360B` (drive Jet1TB) and pushed to GitHub the same day. The drive is the working copy; GitHub is the backup and history.

## Standard folder layout

| Folder | What goes in it | On GitHub |
|---|---|---|
| `app\` | Source files, styles, build scripts, LAN server | Yes |
| `tests\` | Automated checks | Yes |
| `release\` | The built app that people open | Yes |
| `docs\` | This plan, project notes, chosen screenshots | Yes |
| `private\` | Access codes, credentials, real café or customer data | Never |
| `scratch\` | Test captures, browser profiles, installed packages | Never |
| `archive\` | Old versions kept for reference | No |

## Routine for every change

1. Get the latest from GitHub.
2. Change the files in `app\`.
3. Build and run the tests.
4. Check the screens.
5. Commit and push to a branch, then open or update a pull request.
6. Merge and deploy only when the owner asks.

## Steps, in order

- [ ] 1. Put the folder under Git with the ignore rules above, and push a first snapshot before moving anything.
- [ ] 2. Move files into the standard layout, fix the build and server paths, and run all tests.
- [ ] 3. Settle on one version. Today there are three: the local build (passwords 0001 and 0002), pull request 1, and branch `staff-09-vercel`. The last two are in `tiffin-pos`.
- [ ] 4. Owner dashboard: shrink the empty activity panel, move "Review now" up on phones, match the staff style, add a phone bottom bar. Then long pages and wasted space.
- [ ] 5. Deploy to Vercel.

## Open points

- Repository: `YashasviThakur/tiffin-pos` (public), folder `prototypes/cn-360b/project`. Private files stay on the drive.
- Passwords show on the sign-in screen, so a public site lets anyone sign in as owner.
