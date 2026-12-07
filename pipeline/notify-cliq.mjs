// Posts a message to a Zoho Cliq channel (US data centre, cliq.zoho.com) through a webhook token.
// Usage: node pipeline/notify-cliq.mjs "message text"   (Cliq markdown: *bold*, links as plain URLs)
// Needs CLIQ_WEBHOOK_TOKEN (Profile > Bots & Tools > Webhook Tokens) and CLIQ_CHANNEL (the channel's unique name).
// Without them it does nothing and exits 0, so a workflow never fails for want of a chat message.
// Exit 1 only with --strict (used by the test workflow), so a Cliq outage never fails a site run.
const token = process.env.CLIQ_WEBHOOK_TOKEN, channel = process.env.CLIQ_CHANNEL;
const strict = process.argv.includes('--strict');
const text = process.argv.slice(2).filter(a => a !== '--strict').join(' ').trim();
const host = process.env.CLIQ_HOST || 'https://cliq.zoho.com';
if (!token || !channel) { console.log('Cliq: CLIQ_WEBHOOK_TOKEN or CLIQ_CHANNEL not set, nothing sent'); process.exit(0); }
if (!text) { console.log('Cliq: no message text, nothing sent'); process.exit(strict ? 1 : 0); }
const url = `${host}/api/v2/channelsbyname/${encodeURIComponent(channel.trim().replace(/^#/, ''))}/message?zapikey=${encodeURIComponent(token.trim())}`;
try {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  if (r.ok) { console.log(`Cliq: sent (HTTP ${r.status})`); process.exit(0); }
  console.log(`Cliq: failed (HTTP ${r.status}): ${(await r.text()).slice(0, 400)}`);
} catch (e) { console.log(`Cliq: failed: ${e.message}`); }
process.exit(strict ? 1 : 0);
