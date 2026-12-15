# Contacts sheet: new sites added automatically

When the Daily site run puts a new site live, `pipeline/sheet-add.mjs` sends that studio's own contact details
(Google Maps listing first, then its original website; never GKB's number) to the **Sites** tab of the Google Sheet
"GKB Labs – Redesigned Studio Contacts (Hyderabad)". The sheet adds one row, formatted like the row above it, with
Status set to "Not contacted". A site already in the sheet (same redesign link) is not added again.

The sheet receives the row through a small Apps Script attached to it (`apps-script.gs`). Set it up once:

1. Open the sheet, then **Extensions > Apps Script**.
2. Delete what is in `Code.gs`, paste the whole of `sheet/apps-script.gs`, and save.
3. **Deploy > New deployment**. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**. Click Deploy and
   allow the access Google asks for (it is your own script editing your own sheet).
4. Copy the **Web app URL** (it ends in `/exec`).
5. In GitHub, repo `sreekar-gkb/gkb-site-factory` > **Settings > Secrets and variables > Actions > New repository
   secret**. Name: `SHEET_WEBHOOK_URL`. Value: the URL from step 4.

Without the secret the step sends nothing and the run carries on.

Check it: run `node pipeline/sheet-add.mjs all` with `SHEET_WEBHOOK_URL` set. Every live site is sent; the sheet
answers with which rows it added and which it already had (all of them, if the sheet is up to date).
Preview without sending: `SHEET_DRY=1 node pipeline/sheet-add.mjs all`.

If you edit the script later, use **Deploy > Manage deployments > Edit > New version** so the URL stays the same.
