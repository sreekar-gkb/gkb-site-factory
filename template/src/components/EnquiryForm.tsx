'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

/** Demo enquiry form. This is a concept site, so nothing is sent or stored: submitting only shows the
 *  thank-you page, which gives the business's real phone number. */
export function EnquiryForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="enquiry"
      data-gkb="enquiry-form"
      onSubmit={e => { e.preventDefault(); setBusy(true); router.push('/thanks'); }}
    >
      <label>Name<input name="name" autoComplete="name" required /></label>
      <label>Phone<input name="phone" type="tel" autoComplete="tel" required /></label>
      <label>What would you like designed?<textarea name="message" rows={3} /></label>
      <button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send enquiry'}</button>
      <small>Demo form: this concept stores nothing.</small>
    </form>
  );
}
