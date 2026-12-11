'use client';

import { useEffect, useState } from 'react';
import { getChatbotKeyStatus, saveChatbotKey, removeChatbotKey, type ChatbotKeyStatus } from '@/lib/api';

type Colors = { bg: string; border: string; textMain: string; textMuted: string };

/** Settings card: the Gemini API key behind the website's "Ask RKM AI" chat. Saved separately from the rest of Settings. */
export default function ChatbotKeyCard({ colors }: { colors: Colors }) {
  const [status, setStatus] = useState<ChatbotKeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => { getChatbotKeyStatus().then(setStatus).catch(e => setError(e.message)); }, []);

  async function save() {
    setBusy(true); setError(''); setDone('');
    try {
      const s = await saveChatbotKey(key.trim());
      setStatus(s); setKey('');
      setDone('Key verified and saved. The chat assistant switches to it within a minute — no restart needed.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to save the key'); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm('Remove the saved key? The chat assistant will fall back to the key on the server (it still answers from your live catalogue).')) return;
    setBusy(true); setError(''); setDone('');
    try { setStatus(await removeChatbotKey()); setDone('Saved key removed.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Failed to remove the key'); }
    finally { setBusy(false); }
  }

  return (
    <section className="rounded-[2rem] border overflow-hidden shadow-sm" style={{ backgroundColor: colors.bg, borderColor: colors.border }}>
      <div className="px-8 py-6 border-b flex items-center gap-3" style={{ borderColor: colors.border }}>
        <div className="w-1.5 h-7 rounded-full" style={{ backgroundColor: '#B8975A' }} />
        <div>
          <h2 className="text-[15px] font-bold" style={{ color: colors.textMain }}>Website Chat Assistant (Gemini key)</h2>
          <p className="text-[11px] mt-0.5" style={{ color: colors.textMuted }}>
            The &quot;Ask RKM AI&quot; chat on the website always answers from your live products, prices and stock. A Gemini key makes its replies more natural. This is saved on its own, not with the Save button below.
          </p>
        </div>
      </div>
      <div className="px-8 py-6 space-y-4">
        <div className={`p-3 rounded-xl border text-xs font-bold ${status?.configured ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-amber-50 border-amber-100 text-amber-700'}`}>
          {!status ? 'Checking…'
            : status.configured
              ? `Saved key ending …${status.last4}${status.updated_by ? ` (set by ${status.updated_by})` : ''}`
              : 'No key saved here — the assistant uses the key on the server.'}
        </div>
        {error && <div className="p-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-xs font-bold">{error}</div>}
        {done && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 text-xs font-bold">{done}</div>}

        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <label className="flex-1 block text-[10px] font-bold uppercase tracking-widest" style={{ color: colors.textMuted }}>
            {status?.configured ? 'Replace with a new key' : 'Google Gemini API key'}
            <input type="password" autoComplete="off" spellCheck={false} placeholder="AIza… or AQ.…" value={key} onChange={e => setKey(e.target.value)}
              className="mt-1 w-full px-4 py-2.5 border rounded-xl text-sm font-mono outline-none normal-case tracking-normal"
              style={{ borderColor: colors.border, color: colors.textMain, backgroundColor: 'transparent' }} />
          </label>
          <button type="button" disabled={busy || !key.trim()} onClick={save}
            className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold uppercase tracking-widest disabled:opacity-50">
            {busy ? 'Verifying…' : 'Verify & save'}
          </button>
          {status?.configured && (
            <button type="button" disabled={busy} onClick={remove}
              className="px-4 py-2.5 rounded-xl text-xs font-bold uppercase tracking-widest text-red-600 hover:bg-red-50 disabled:opacity-50">
              Remove
            </button>
          )}
        </div>
        <p className="text-[11px] leading-relaxed" style={{ color: colors.textMuted }}>
          Create a key in Google AI Studio (aistudio.google.com &rarr; Get API key). It is tested with Google before saving, stored encrypted and never shown again.
        </p>
      </div>
    </section>
  );
}
