// Receives a newly deployed site from the site factory (pipeline/sheet-add.mjs) and adds it as a row to the "Sites"
// tab of the "GKB Labs – Redesigned Studio Contacts (Hyderabad)" Google Sheet. Set up once: see sheet/README.md.
// A site already in the sheet (same redesign link in column J) is left as it is, so sending one twice adds one row.
// Columns: A # | B Studio | C Area | D Phone | E Email | F WhatsApp | G Other phones | H Other emails |
//          I Their website | J Redesign (live) | K Status (dropdown)
const TAB = 'Sites';
const SHEET_ID = '1fKvrwcvhgEcFX2jYAYoqYwDhVa853VlOaSWoUR8NjQc'; // standalone script: opens the sheet by ID
const FIRST_ROW = 4; // rows 1-3: title, summary line, header

function doPost(e) {
  try {
    const s = JSON.parse(e.postData.contents);
    const sites = Array.isArray(s.sites) ? s.sites : [s];
    const added = [], skipped = [];
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      for (const x of sites) (addSite(x) ? added : skipped).push(x.studio || x.redesign);
    } finally { lock.releaseLock(); }
    return out({ ok: true, added, skipped });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function addSite(x) {
  if (!x || !/^https:\/\/[a-z0-9-]+\.pages\.dev\/?$/.test(x.redesign || '') || !x.studio) return false;
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
  const last = Math.max(sh.getLastRow(), FIRST_ROW - 1);
  if (last >= FIRST_ROW) {
    // Formulas and shown text both count, so rows typed by hand (plain links) are not added twice.
    const col = sh.getRange(FIRST_ROW, 10, last - FIRST_ROW + 1, 1);
    const links = col.getFormulas().flat().concat(col.getDisplayValues().flat()).join('\n').toLowerCase();
    if (links.indexOf(hostOf(x.redesign).toLowerCase()) !== -1) return false;
  }
  const row = last + 1;
  // The new row looks like the one above it: fonts, banding, borders, dropdown and its colours.
  if (last >= FIRST_ROW) sh.getRange(last, 1, 1, 11).copyTo(sh.getRange(row, 1, 1, 11), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  const host = hostOf;
  const link = u => u ? `=HYPERLINK("${u}","${host(u)}")` : '';
  const text = v => v ? "'" + v : '';
  sh.getRange(row, 1, 1, 11).setValues([[
    '=ROW()-3', x.studio, x.area || '', text(x.phone), x.email || '', text(x.whatsapp), text(x.otherPhones),
    x.otherEmails || '', link(x.website), link(x.redesign), 'Not contacted',
  ]]);
  sh.setRowHeight(row, sh.getRowHeight(last));
  return true;
}

function hostOf(u) {
  return String(u || '').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
