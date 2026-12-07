// Posts a message to a Zoho Cliq channel (US data centre, cliq.zoho.com) through a webhook token.
// Usage: node pipeline/notify-cliq.mjs [--strict] "message text"   or   import { sendCliq } from './notify-cliq.mjs'
// Cliq markdown: *bold*, plain URLs become links. Needs CLIQ_WEBHOOK_TOKEN (Profile > Bots & Tools > Webhook Tokens)
// and CLIQ_CHANNEL (the channel's unique name). Without them nothing is sent, and a failed send never throws, so a
// site run never fails for want of a chat message. Exit 1 only with --strict (used by the test workflow).
import { pathToFileURL } from 'node:url';

export async function sendCliq(text) {
  const token = process.env.CLIQ_WEBHOOK_TOKEN, channel = process.env.CLIQ_CHANNEL;
  const host = process.env.CLIQ_HOST || 'https://cliq.zoho.com';
  if (process.env.CLIQ_DRY) { console.log(`Cliq (dry run, not sent):\n${text}`); return true; }
  if (!token || !channel) { console.log('Cliq: CLIQ_WEBHOOK_TOKEN or CLIQ_CHANNEL not set, nothing sent'); return false; }
  if (!text?.trim()) { console.log('Cliq: no message text, nothing sent'); return false; }
  const url = `${host}/api/v2/channelsbyname/${encodeURIComponent(channel.trim().replace(/^#/, ''))}/message?zapikey=${encodeURIComponent(token.trim())}`;
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: text.trim() }), signal: AbortSignal.timeout(20000) });
    if (r.ok) { console.log(`Cliq: sent (HTTP ${r.status})`); return true; }
    console.log(`Cliq: failed (HTTP ${r.status}): ${(await r.text()).slice(0, 400)}`);
  } catch (e) { console.log(`Cliq: failed: ${e.message}`); }
  return false;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const strict = process.argv.includes('--strict');
  const ok = await sendCliq(process.argv.slice(2).filter(a => a !== '--strict').join(' '));
  process.exit(strict && !ok ? 1 : 0);
}
