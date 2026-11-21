'use client';

import { useEffect, useRef, useState } from 'react';
import { answer, START, type ChatOut } from '@/lib/chat';
import { site } from '@/lib/site';

interface Msg { from: 'bot' | 'you'; text: string }

/** Mandatory demo chat assistant (bottom-right). Answers only from the business's own website facts;
 *  nothing is sent anywhere or stored. */
export function Chatbot() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([{ from: 'bot', text: START.reply }]);
  const [chips, setChips] = useState<string[]>(START.chips);
  const [input, setInput] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, open]);

  const ask = (q: string) => {
    if (!q.trim()) return;
    const out: ChatOut = answer(q);
    setMsgs(m => [...m, { from: 'you', text: q }, { from: 'bot', text: out.reply }]);
    setChips(out.chips);
    setInput('');
  };

  return (
    <div className="gkb-chat" data-gkb="chatbot" data-open={open}>
      {open && (
        <section className="gkb-chat__panel" aria-label={`Ask about ${site.business.name}`}>
          <header>
            <b>Ask {site.business.name}</b>
            <small>Demo assistant · stores nothing</small>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close chat">×</button>
          </header>
          <div className="gkb-chat__list" ref={list} aria-live="polite">
            {msgs.map((m, i) => <p key={i} className={`gkb-chat__msg gkb-chat__msg--${m.from}`}>{m.text}</p>)}
          </div>
          <div className="gkb-chat__chips">
            {chips.map(c => <button key={c} type="button" onClick={() => ask(c)}>{c}</button>)}
          </div>
          <form onSubmit={e => { e.preventDefault(); ask(input); }}>
            <input value={input} onChange={e => setInput(e.target.value)} placeholder="Type a question" aria-label="Your question" data-gkb="chat-input" />
            <button type="submit">Send</button>
          </form>
        </section>
      )}
      <button type="button" className="gkb-chat__toggle" data-gkb="chat-toggle" onClick={() => setOpen(o => !o)}
              aria-expanded={open} aria-label={open ? 'Close chat' : 'Open chat assistant'}>
        {open ? '×' : 'Ask us'}
      </button>
    </div>
  );
}
