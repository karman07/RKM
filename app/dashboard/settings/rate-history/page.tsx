'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { API_BASE } from '@/lib/api';

type RateChange = { metal: string; purity: string; old: number | null; new: number | null; diff: number; pct: number | null };
type Row = {
  _id: string;
  at: string;
  ip: string;
  user?: { name?: string; email?: string; role?: string };
  rate_changes: RateChange[];
};

const inr = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN')}`);
const when = (d: string) =>
  new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

export default function RateHistoryPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [days, setDays] = useState(30);
  const [metal, setMetal] = useState<'all' | 'gold' | 'silver'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch(`${API_BASE}/settings/rate-history?days=${days}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem('admin_token') || ''}` },
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 403 ? 'Only admin can view this.' : `Could not load (${r.status})`);
        return r.json();
      })
      .then((d) => setRows(Array.isArray(d) ? d : []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [days]);

  const shown = rows
    .map((r) => ({ ...r, rate_changes: r.rate_changes.filter((c) => metal === 'all' || c.metal === metal) }))
    .filter((r) => r.rate_changes.length > 0);

  return (
    <div className="p-6 max-w-5xl">
      <Link href="/dashboard/settings" className="text-xs font-semibold text-blue-700 hover:underline">← Back to Pricing Control</Link>
      <h1 className="text-2xl font-bold mt-2">Rate Change History</h1>
      <p className="text-sm text-gray-500 mt-0.5 mb-5">Who changed the gold and silver rates, when, and by how much. Recorded from the day this was switched on.</p>

      <div className="flex flex-wrap gap-2 mb-4">
        {(['all', 'gold', 'silver'] as const).map((m) => (
          <button key={m} onClick={() => setMetal(m)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase border ${metal === m ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-gray-600 border-gray-200'}`}>{m}</button>
        ))}
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="ml-auto px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-200 bg-white">
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
          <option value={90}>Last 90 days</option>
          <option value={365}>Last year</option>
        </select>
      </div>

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!loading && !error && shown.length === 0 && <p className="text-sm text-gray-500">No rate changes recorded in this period.</p>}

      <div className="space-y-3">
        {shown.map((r) => (
          <div key={r._id} className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3">
              <span className="font-bold text-gray-900">{r.user?.name || 'Unknown user'}</span>
              {r.user?.role && <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{r.user.role}</span>}
              <span className="text-xs text-gray-500">{r.user?.email}</span>
              <span className="ml-auto text-xs text-gray-500">{when(r.at)} · IP {r.ip || '—'}</span>
            </div>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-[11px] uppercase text-gray-400"><th className="py-1">Metal</th><th>Purity</th><th>Old</th><th>New</th><th>Change</th></tr></thead>
              <tbody>
                {r.rate_changes.map((c, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="py-1.5 capitalize font-semibold">{c.metal}</td>
                    <td>{c.purity === 'base' ? 'Base rate' : c.purity}</td>
                    <td>{inr(c.old)}</td>
                    <td>{inr(c.new)}</td>
                    <td className={`font-bold ${c.diff > 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {c.diff > 0 ? '+' : ''}{c.diff.toLocaleString('en-IN')}{c.pct != null ? ` (${c.diff > 0 ? '+' : ''}${c.pct}%)` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
