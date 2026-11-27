// The demo chat assistant's answers (src/gkb/chat-data.ts), as a static JSON file fetched on first open.
import { chatData } from '../gkb/chat-data';

export function GET() {
  return new Response(JSON.stringify(chatData()), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
