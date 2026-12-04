'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
} from 'recharts';
import {
  Flame, Plus, Search, X, Scale, Coins, TrendingDown, Recycle, Hourglass, Layers, AlertTriangle, Gem, Receipt, Loader2,
} from 'lucide-react';
import KpiCard from '@/components/KpiCard';
import {
  getMeltDashboard, getMeltBatches, getMeltBatch, createMeltBatch, startMeltBatch, completeMeltBatch,
  cancelMeltBatch, allocateMeltGold, removeMeltAllocation, getInventory, createStockFromMelt, getProducts, getBranches,
  type MeltDashboard, type MeltBatch, type InventoryItem, type Product, type Branch,
} from '@/lib/api';

// ─── helpers ────────────────────────────────────────────────────────────────

const inr = (n: number) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const grams = (n: number) => `${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} g`;
const dateStr = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const monthLabel = (k: string) => {
  const [y, m] = k.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};

/** Mirrors the backend: "22K" → 22/24, "916" → 0.916. Used only to preview expected gold before the batch is saved. */
function fineness(purity?: string): number {
  const raw = String(purity ?? '').trim().toUpperCase();
  if (!raw) return 0;
  const k = raw.match(/^(\d{1,2}(?:\.\d+)?)\s*K(?:T|ARAT)?$/);
  if (k) { const v = Number(k[1]); return v > 0 && v <= 24 ? v / 24 : 0; }
  const n = Number(raw.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n <= 1) return n;
  if (n <= 100) return n / 100;
  if (n <= 1000) return n / 1000;
  return 0;
}

const STATUS_STYLES: Record<string, string> = {
  draft: 'bg-slate-50 text-slate-600 border-slate-200',
  melting: 'bg-orange-50 text-orange-600 border-orange-100',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-100',
  cancelled: 'bg-red-50 text-red-600 border-red-100',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black uppercase tracking-widest ${STATUS_STYLES[status] || STATUS_STYLES.draft}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
      {status}
    </span>
  );
}

const inputCls = 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium outline-none focus:ring-2 focus:ring-blue-500';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5';
const primaryBtn = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-black uppercase tracking-widest hover:bg-blue-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed';
const ghostBtn = 'inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-black uppercase tracking-widest hover:bg-slate-50 transition-all disabled:opacity-50';

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong';
}

// ─── page ───────────────────────────────────────────────────────────────────

export default function GoldMeltingPage() {
  const [dash, setDash] = useState<MeltDashboard | null>(null);
  const [batches, setBatches] = useState<MeltBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [months, setMonths] = useState(6);
  const [threshold, setThreshold] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [d, list] = await Promise.all([
        getMeltDashboard(months, threshold),
        getMeltBatches(1, 200, { status: statusFilter || undefined, search: search.trim() || undefined }),
      ]);
      setDash(d);
      setBatches(list.data);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [months, threshold, statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  const k = dash?.kpis;
  const chartData = useMemo(() => (dash?.trend ?? []).map(t => ({ ...t, label: monthLabel(t.month) })), [dash]);
  const chartEmpty = chartData.every(t => t.melted === 0 && t.recovered === 0 && t.reused === 0);

  return (
    <div className="space-y-6 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-orange-600 mb-1">Asset Custody</p>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">Gold Melting</h1>
          <p className="text-sm text-slate-400 font-medium mt-1">
            Melt stock back to pure gold, track the loss, and build new ornaments from the recovered pool.
          </p>
        </div>
        <button onClick={() => setShowNew(true)} className={primaryBtn}>
          <Plus className="w-4 h-4" /> New Melt Batch
        </button>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
          Trend
          <select value={months} onChange={e => setMonths(Number(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 outline-none">
            {[3, 6, 12, 24].map(m => <option key={m} value={m}>{m} months</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400">
          Flag loss above
          <input
            type="number" min={0} step={0.1} value={threshold}
            onChange={e => setThreshold(Math.max(0, Number(e.target.value) || 0))}
            className="w-20 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 outline-none"
          />
          %
        </label>
      </div>

      {loading && !dash ? (
        <div className="flex items-center justify-center h-64">
          <div className="w-10 h-10 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin" />
        </div>
      ) : dash && k ? (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <KpiCard label="Gold in Pool" value={grams(k.pool_balance)} sub={`≈ ${inr(k.pool_value)} @ ${inr(dash.gold_rate)}/g`} icon={<Coins className="w-4.5 h-4.5" />} accent="#b45309" />
            <KpiCard label="At Refiner" value={grams(k.fine_gold_at_refiner)} sub={`${dash.status_counts.melting} batch(es) melting`} icon={<Flame className="w-4.5 h-4.5" />} accent="#ea580c" />
            <KpiCard label="Fine Gold Recovered" value={grams(k.fine_gold_recovered)} sub={`of ${grams(k.fine_gold_sent)} sent`} icon={<Scale className="w-4.5 h-4.5" />} accent="#059669" />
            <KpiCard label="Melting Loss" value={`${k.loss_percent}%`} sub={`${grams(k.loss_weight)} · ${inr(k.loss_value)}`} icon={<TrendingDown className="w-4.5 h-4.5" />} accent={k.loss_percent > dash.loss_threshold ? '#dc2626' : '#263a5e'} />
            <KpiCard label="Gold Reused" value={`${k.reuse_percent}%`} sub={`${grams(k.pool_used)} into ${k.ornaments_built} ornament(s)`} icon={<Recycle className="w-4.5 h-4.5" />} accent="#4c6291" />
            <KpiCard label="Open Batches" value={k.open_batches} sub={`${dash.status_counts.draft} draft · ${dash.status_counts.melting} melting`} icon={<Hourglass className="w-4.5 h-4.5" />} accent="#d97706" />
            <KpiCard label="Pieces Melted" value={k.pieces_melted} sub={`${grams(k.gross_weight_melted)} gross`} icon={<Gem className="w-4.5 h-4.5" />} accent="#7c3aed" />
            <KpiCard label="Melting Charges" value={inr(k.melting_charges)} sub="paid to refiners" icon={<Receipt className="w-4.5 h-4.5" />} accent="#0f766e" />
          </div>

          {/* Pipeline */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4">Batch pipeline</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(['draft', 'melting', 'completed', 'cancelled'] as const).map((s, i) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
                  className={`relative text-left rounded-xl border p-4 transition-all ${statusFilter === s ? 'ring-2 ring-blue-500' : ''} ${STATUS_STYLES[s]}`}
                >
                  <p className="text-2xl font-black leading-none">{dash.status_counts[s]}</p>
                  <p className="text-[10px] font-black uppercase tracking-widest mt-2 opacity-80">{i + 1}. {s}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Trend + side panels */}
          <div className="grid lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Monthly gold flow (pure gold, grams)</p>
              <p className="text-xs text-slate-400 mb-4">Sent to melt vs recovered vs reused in new ornaments, with loss % on the right axis.</p>
              {chartEmpty ? (
                <div className="h-72 flex items-center justify-center text-sm font-bold text-slate-300 uppercase tracking-widest">No completed melts in this period</div>
              ) : (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData}>
                      <CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <YAxis yAxisId="g" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={48} />
                      <YAxis yAxisId="p" orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} width={40} unit="%" />
                      <Tooltip formatter={(v, n) => (n === 'Loss %' ? [`${v}%`, n] : [`${Number(v).toFixed(3)} g`, n])} />
                      <Legend />
                      <Bar yAxisId="g" dataKey="melted" name="Sent to melt" fill="#c7d0e7" radius={[4, 4, 0, 0]} />
                      <Bar yAxisId="g" dataKey="recovered" name="Recovered" fill="#059669" radius={[4, 4, 0, 0]} />
                      <Bar yAxisId="g" dataKey="reused" name="Reused" fill="#b45309" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="p" type="monotone" dataKey="loss_percent" name="Loss %" stroke="#dc2626" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="space-y-4">
              {/* Alerts */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
                <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 mb-3">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-500" /> Loss alerts (&gt; {dash.loss_threshold}%)
                </p>
                {dash.alerts.length === 0 ? (
                  <p className="text-sm font-medium text-emerald-600">All completed melts are within the threshold.</p>
                ) : (
                  <ul className="space-y-2">
                    {dash.alerts.map(a => (
                      <li key={a._id}>
                        <button onClick={() => setOpenId(a._id)} className="w-full flex items-center justify-between gap-3 rounded-xl border border-red-100 bg-red-50/60 px-3 py-2 text-left hover:bg-red-50">
                          <span>
                            <span className="block text-xs font-black font-mono text-slate-800">{a.batch_number}</span>
                            <span className="block text-[11px] text-slate-500">{a.refiner_name || 'No refiner'} · {grams(a.loss_weight)} lost</span>
                          </span>
                          <span className="text-sm font-black text-red-600">{a.loss_percent}%</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Refiners */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
                <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 mb-3">
                  <Layers className="w-3.5 h-3.5" /> Refiner performance
                </p>
                {dash.refiners.length === 0 ? (
                  <p className="text-sm font-medium text-slate-300">No completed melts yet.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[10px] font-black uppercase tracking-widest text-slate-400">
                        <th className="pb-2">Refiner</th><th className="pb-2 text-right">Batches</th><th className="pb-2 text-right">Loss</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {dash.refiners.map(r => (
                        <tr key={r.refiner}>
                          <td className="py-2 font-bold text-slate-700">{r.refiner}</td>
                          <td className="py-2 text-right text-slate-500">{r.batches}</td>
                          <td className={`py-2 text-right font-black ${r.loss_percent > dash.loss_threshold ? 'text-red-600' : 'text-slate-700'}`}>{r.loss_percent}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Batches */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-100">
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold uppercase tracking-widest text-slate-600 outline-none">
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="melting">Melting</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <div className="flex-1 relative min-w-[200px]">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search batch no., refiner or item code…" className="w-full pl-9 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium outline-none focus:ring-2 focus:ring-blue-500" />
            <Search className="absolute left-3 top-3 text-slate-300 w-4 h-4" />
          </div>
        </div>
        {batches.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-52 gap-2">
            <p className="text-sm font-bold text-slate-300 uppercase tracking-widest">No melt batches found</p>
            <button onClick={() => setShowNew(true)} className="text-xs font-bold text-blue-600 hover:underline">Start your first melt</button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100">
                  {['Batch', 'Refiner', 'Pieces', 'Pure gold in', 'Recovered', 'Loss', 'Pool left', 'Status', 'Date'].map((h, i) => (
                    <th key={h} className={`px-5 py-3.5 text-[10px] font-black text-slate-400 uppercase tracking-widest ${i >= 2 && i <= 6 ? 'text-right' : 'text-left'}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {batches.map(b => (
                  <tr key={b._id} onClick={() => setOpenId(b._id)} className="hover:bg-slate-50/60 cursor-pointer transition-colors">
                    <td className="px-5 py-4 text-sm font-black font-mono text-blue-700">{b.batch_number}</td>
                    <td className="px-5 py-4 text-sm font-bold text-slate-700">{b.refiner_name || '—'}</td>
                    <td className="px-5 py-4 text-right text-sm text-slate-600">{b.items.length}</td>
                    <td className="px-5 py-4 text-right text-sm font-bold text-slate-800">{grams(b.expected_fine_weight)}</td>
                    <td className="px-5 py-4 text-right text-sm text-slate-600">{b.status === 'completed' ? grams(b.recovered_fine_weight) : '—'}</td>
                    <td className={`px-5 py-4 text-right text-sm font-black ${b.status === 'completed' && dash && b.loss_percent > dash.loss_threshold ? 'text-red-600' : 'text-slate-600'}`}>
                      {b.status === 'completed' ? `${b.loss_percent}%` : '—'}
                    </td>
                    <td className="px-5 py-4 text-right text-sm font-bold text-amber-700">{b.status === 'completed' ? grams(b.pool_balance) : '—'}</td>
                    <td className="px-5 py-4"><StatusBadge status={b.status} /></td>
                    <td className="px-5 py-4 text-xs text-slate-500">{dateStr(b.completed_at || b.melting_started_at || b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showNew && (
        <NewBatchModal
          onClose={() => setShowNew(false)}
          onCreated={id => { setShowNew(false); load(); setOpenId(id); }}
        />
      )}
      {openId && <BatchDrawer id={openId} onClose={() => setOpenId(null)} onChanged={load} lossThreshold={threshold} />}
    </div>
  );
}

// ─── item picker (shared) ───────────────────────────────────────────────────

function productOf(it: InventoryItem) {
  return typeof it.product_id === 'object' && it.product_id ? it.product_id : null;
}

function useItemSearch(status: string) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<InventoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const params: Record<string, string> = { page: '1', limit: '30' };
        if (status) params.status = status;
        if (q.trim()) params.search = q.trim();
        const res = await getInventory(params);
        if (!cancelled) setRows(res.data);
      } catch (e) {
        if (!cancelled) toast.error(errMsg(e));
      } finally {
        if (!cancelled) setBusy(false);
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q, status]);
  return { q, setQ, rows, busy };
}

// ─── new batch modal ────────────────────────────────────────────────────────

function NewBatchModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [status, setStatus] = useState('available');
  const { q, setQ, rows, busy } = useItemSearch(status);
  const [picked, setPicked] = useState<Map<string, InventoryItem>>(new Map());
  const [refiner, setRefiner] = useState('');
  const [charge, setCharge] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const toggle = (it: InventoryItem) =>
    setPicked(prev => {
      const next = new Map(prev);
      if (next.has(it._id)) next.delete(it._id); else next.set(it._id, it);
      return next;
    });

  const totals = useMemo(() => {
    let net = 0, fine = 0, unknown = 0;
    picked.forEach(it => {
      net += it.net_weight || 0;
      const f = fineness(productOf(it)?.purity);
      if (f === 0 && (it.net_weight || 0) > 0) unknown++;
      fine += (it.net_weight || 0) * f;
    });
    return { net, fine, unknown };
  }, [picked]);

  async function submit() {
    setSaving(true);
    try {
      const b = await createMeltBatch({
        item_ids: [...picked.keys()],
        refiner_name: refiner.trim() || undefined,
        melting_charge: charge ? Number(charge) : undefined,
        reason: reason.trim() || undefined,
      });
      toast.success(`Batch ${b.batch_number} created`);
      onCreated(b._id);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h2 className="text-lg font-black text-slate-900">New melt batch</h2>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>

        <div className="grid md:grid-cols-2 gap-6 p-6 overflow-y-auto">
          {/* picker */}
          <div>
            <p className={labelCls}>1 · Choose stock to melt</p>
            <div className="flex gap-2 mb-3">
              <select value={status} onChange={e => setStatus(e.target.value)} className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 outline-none">
                <option value="available">Available</option>
                <option value="damaged">Damaged</option>
                <option value="returned">Returned</option>
                <option value="reserved">Reserved</option>
                <option value="issued_to_sales">Issued to sales</option>
              </select>
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search code, barcode, HUID or name…" className={inputCls} />
            </div>
            <div className="border border-slate-100 rounded-xl divide-y divide-slate-50 max-h-80 overflow-y-auto">
              {busy && <p className="p-4 text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching…</p>}
              {!busy && rows.length === 0 && <p className="p-4 text-xs text-slate-400">No items found.</p>}
              {rows.map(it => {
                const p = productOf(it);
                const on = picked.has(it._id);
                return (
                  <label key={it._id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer ${on ? 'bg-blue-50/60' : 'hover:bg-slate-50'}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(it)} className="accent-blue-600" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-bold text-slate-800 truncate">{p?.name || 'Item'}</span>
                      <span className="block text-[11px] text-slate-400 font-mono">{it.unique_item_code}</span>
                    </span>
                    <span className="text-right text-[11px] text-slate-500">
                      <span className="block font-bold">{p?.purity || '—'}</span>
                      <span className="block">{grams(it.net_weight ?? 0)}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* summary */}
          <div>
            <p className={labelCls}>2 · Batch details</p>
            <div className="space-y-3">
              <div><label className={labelCls}>Refiner / karigar</label><input value={refiner} onChange={e => setRefiner(e.target.value)} className={inputCls} placeholder="e.g. Sharma Refinery" /></div>
              <div><label className={labelCls}>Melting charge (₹)</label><input type="number" min={0} value={charge} onChange={e => setCharge(e.target.value)} className={inputCls} /></div>
              <div><label className={labelCls}>Reason</label><input value={reason} onChange={e => setReason(e.target.value)} className={inputCls} placeholder="Old design, damaged, slow-moving…" /></div>
            </div>

            <div className="mt-5 rounded-xl bg-slate-50 border border-slate-100 p-4 text-sm">
              <p className="font-black text-slate-700 mb-2">{picked.size} piece(s) selected</p>
              <div className="flex justify-between text-slate-500"><span>Net metal weight</span><b className="text-slate-800">{grams(totals.net)}</b></div>
              <div className="flex justify-between text-slate-500"><span>Expected pure gold</span><b className="text-amber-700">{grams(totals.fine)}</b></div>
              {totals.unknown > 0 && <p className="mt-2 text-xs font-bold text-red-600">{totals.unknown} item(s) have no recognisable purity — the batch cannot be created until that is fixed on the product.</p>}
              <p className="mt-2 text-[11px] text-slate-400">The items stay sellable until you press “Start melt”.</p>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-100">
          <button onClick={onClose} className={ghostBtn}>Cancel</button>
          <button onClick={submit} disabled={saving || picked.size === 0} className={primaryBtn}>
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Create draft
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── batch drawer ───────────────────────────────────────────────────────────

function BatchDrawer({ id, onClose, onChanged, lossThreshold }: { id: string; onClose: () => void; onChanged: () => void; lossThreshold: number }) {
  const [b, setB] = useState<MeltBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovered, setRecovered] = useState('');
  const [charge, setCharge] = useState('');
  const [allocItem, setAllocItem] = useState<InventoryItem | null>(null);
  const [allocWeight, setAllocWeight] = useState('');
  const [allocNote, setAllocNote] = useState('');
  const [mode, setMode] = useState<'new' | 'link'>('new');
  const { q, setQ, rows, busy: searching } = useItemSearch('');

  useEffect(() => {
    let alive = true;
    getMeltBatch(id)
      .then(res => { if (alive) setB(res); })
      .catch(e => { if (alive) toast.error(errMsg(e)); });
    return () => { alive = false; };
  }, [id]);

  async function run(fn: () => Promise<MeltBatch>, ok: string) {
    setBusy(true);
    try {
      const next = await fn();
      setB(prev => ({ ...(prev as MeltBatch), ...next }));
      toast.success(ok);
      onChanged();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!b) {
    return <Shell onClose={onClose}><div className="flex items-center justify-center h-64"><Loader2 className="w-6 h-6 animate-spin text-slate-300" /></div></Shell>;
  }

  const recNum = Number(recovered);
  const previewLoss = recovered !== '' && b.expected_fine_weight > 0 ? Math.max(0, ((b.expected_fine_weight - recNum) / b.expected_fine_weight) * 100) : null;

  return (
    <Shell onClose={onClose}>
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <p className="font-mono text-lg font-black text-slate-900">{b.batch_number}</p>
          <p className="text-xs text-slate-400 mt-0.5">{b.refiner_name || 'No refiner'} · created {dateStr(b.createdAt)}</p>
        </div>
        <StatusBadge status={b.status} />
      </div>

      <div className="grid grid-cols-2 gap-3 mb-5">
        <Stat label="Pure gold in" value={grams(b.expected_fine_weight)} />
        <Stat label="Net metal" value={grams(b.total_net_weight)} />
        {b.status === 'completed' && (
          <>
            <Stat label="Recovered" value={grams(b.recovered_fine_weight)} />
            <Stat label="Loss" value={`${grams(b.loss_weight)} (${b.loss_percent}%)`} tone={b.loss_percent > lossThreshold ? 'bad' : undefined} />
            <Stat label="Used in ornaments" value={grams(b.pool_used)} />
            <Stat label="Pool left" value={grams(b.pool_balance)} tone="gold" />
          </>
        )}
      </div>

      {b.reason && <p className="text-xs text-slate-500 mb-4"><b>Reason:</b> {b.reason}</p>}

      {/* actions */}
      {b.status === 'draft' && (
        <div className="flex gap-2 mb-6">
          <button disabled={busy} onClick={() => run(() => startMeltBatch(b._id), 'Melting started — items removed from stock')} className={primaryBtn}><Flame className="w-4 h-4" /> Start melt</button>
          <button disabled={busy} onClick={() => run(() => cancelMeltBatch(b._id), 'Batch cancelled')} className={ghostBtn}>Cancel batch</button>
        </div>
      )}

      {b.status === 'melting' && (
        <div className="rounded-xl border border-orange-100 bg-orange-50/50 p-4 mb-6 space-y-3">
          <p className="text-xs font-black uppercase tracking-widest text-orange-700">Record what the refiner returned</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Recovered pure gold (g)</label>
              <input type="number" min={0} step="0.001" value={recovered} onChange={e => setRecovered(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Melting charge (₹)</label>
              <input type="number" min={0} value={charge} onChange={e => setCharge(e.target.value)} placeholder={String(b.melting_charge || 0)} className={inputCls} />
            </div>
          </div>
          {previewLoss !== null && (
            <p className={`text-xs font-bold ${previewLoss > lossThreshold ? 'text-red-600' : 'text-slate-500'}`}>
              Loss would be {previewLoss.toFixed(2)}% ({grams(Math.max(0, b.expected_fine_weight - recNum))})
            </p>
          )}
          <div className="flex gap-2">
            <button
              disabled={busy || recovered === '' || !Number.isFinite(recNum)}
              onClick={() => run(() => completeMeltBatch(b._id, { recovered_fine_weight: recNum, melting_charge: charge !== '' ? Number(charge) : undefined }), 'Melt completed — gold added to the pool')}
              className={primaryBtn}
            >Complete melt</button>
            <button disabled={busy} onClick={() => run(() => cancelMeltBatch(b._id), 'Melt cancelled — items restored to stock')} className={ghostBtn}>Cancel &amp; restore items</button>
          </div>
        </div>
      )}

      {/* pool usage */}
      {b.status === 'completed' && (
        <div className="mb-6">
          <p className={labelCls}>Use this pool</p>
          {b.pool_balance <= 0.0005 ? (
            <p className="text-xs text-slate-400">The pool is fully used.</p>
          ) : (
            <>
            <div className="flex gap-2 mb-3">
              {([['new', 'Add new item to inventory'], ['link', 'Link an existing item']] as const).map(([m, label]) => (
                <button key={m} onClick={() => setMode(m)} className={`px-3.5 py-2 rounded-xl border text-[10px] font-black uppercase tracking-widest transition-all ${mode === m ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`}>{label}</button>
              ))}
            </div>
            {mode === 'new' ? (
              <NewStockForm
                batch={b}
                onDone={next => { setB(prev => ({ ...(prev as MeltBatch), ...next })); onChanged(); }}
              />
            ) : (
            <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-4 space-y-3">
              {allocItem ? (
                <div className="flex items-center justify-between rounded-lg bg-white border border-slate-100 px-3 py-2">
                  <span className="text-sm font-bold text-slate-800">{productOf(allocItem)?.name || 'Item'} <span className="font-mono text-xs text-slate-400">{allocItem.unique_item_code}</span></span>
                  <button onClick={() => setAllocItem(null)} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
                </div>
              ) : (
                <>
                  <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find the new ornament in stock (code, barcode, HUID or name)…" className={inputCls} />
                  {q.trim() && (
                    <div className="border border-slate-100 bg-white rounded-xl divide-y divide-slate-50 max-h-44 overflow-y-auto">
                      {searching && <p className="p-3 text-xs text-slate-400">Searching…</p>}
                      {rows.filter(r => r.status !== 'melted').map(r => (
                        <button key={r._id} onClick={() => { setAllocItem(r); setQ(''); }} className="w-full text-left px-3 py-2 hover:bg-slate-50">
                          <span className="text-sm font-bold text-slate-800">{productOf(r)?.name || 'Item'}</span>
                          <span className="ml-2 font-mono text-[11px] text-slate-400">{r.unique_item_code}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Pure gold used (g) · max {b.pool_balance.toFixed(3)}</label>
                  <input type="number" min={0} step="0.001" max={b.pool_balance} value={allocWeight} onChange={e => setAllocWeight(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Note</label>
                  <input value={allocNote} onChange={e => setAllocNote(e.target.value)} className={inputCls} />
                </div>
              </div>
              <button
                disabled={busy || !allocItem || !(Number(allocWeight) > 0)}
                onClick={async () => {
                  await run(() => allocateMeltGold(b._id, { inventory_item_id: allocItem!._id, fine_weight_used: Number(allocWeight), note: allocNote || undefined }), 'Gold allocated to the new ornament');
                  setAllocItem(null); setAllocWeight(''); setAllocNote('');
                }}
                className={primaryBtn}
              >Use gold</button>
            </div>
            )}
            </>
          )}
        </div>
      )}

      {b.allocations.length > 0 && (
        <div className="mb-6">
          <p className={labelCls}>New ornaments built from this batch</p>
          <ul className="divide-y divide-slate-50 border border-slate-100 rounded-xl">
            {b.allocations.map(a => (
              <li key={a._id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-slate-800 truncate">{a.name || 'Ornament'}</span>
                  <span className="block text-[11px] text-slate-400 font-mono">{a.unique_item_code} · {dateStr(a.allocated_at)}{a.note ? ` · ${a.note}` : ''}</span>
                </span>
                <span className="flex items-center gap-3">
                  <b className="text-sm text-amber-700">{grams(a.fine_weight_used)}</b>
                  <button disabled={busy} onClick={() => run(() => removeMeltAllocation(b._id, a._id), 'Allocation removed — gold returned to pool')} className="text-slate-300 hover:text-red-500"><X className="w-4 h-4" /></button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* items */}
      <p className={labelCls}>Pieces in this batch</p>
      <ul className="divide-y divide-slate-50 border border-slate-100 rounded-xl">
        {b.items.map(i => (
          <li key={i.inventory_item_id} className="flex items-center justify-between gap-3 px-3 py-2.5">
            <span className="min-w-0">
              <span className="block text-sm font-bold text-slate-800 truncate">{i.name || 'Item'}</span>
              <span className="block text-[11px] text-slate-400 font-mono">{i.unique_item_code} · {i.purity}</span>
            </span>
            <span className="text-right text-[11px] text-slate-500">
              <span className="block">net {grams(i.net_weight)}</span>
              <span className="block font-bold text-amber-700">pure {grams(i.fine_weight)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}

// ─── new stock from pool ────────────────────────────────────────────────────

function NewStockForm({ batch, onDone }: { batch: MeltBatch; onDone: (b: MeltBatch) => void }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [product, setProduct] = useState<Product | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [location, setLocation] = useState<'store' | 'warehouse'>('store');
  const [gross, setGross] = useState('');
  const [net, setNet] = useState('');
  const [stone, setStone] = useState('');
  const [hallmark, setHallmark] = useState('');
  const [override, setOverride] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getBranches().then(r => { if (alive) setBranches(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!q.trim() || product) return;
    let alive = true;
    const t = setTimeout(() => {
      getProducts({ search: q.trim(), limit: '10' })
        .then(r => { if (alive) setResults(r.data); })
        .catch(e => { if (alive) toast.error(errMsg(e)); });
    }, 300);
    return () => { alive = false; clearTimeout(t); };
  }, [q, product]);

  const netNum = Number(net) || 0;
  const auto = netNum * fineness(product?.purity);
  const needed = override !== '' ? Number(override) || 0 : auto;
  const short = needed > batch.pool_balance + 0.0005;
  const weightsBad = (Number(stone) || 0) + netNum > (Number(gross) || 0) + 0.0005;
  const canSubmit = !!product && netNum > 0 && Number(gross) > 0 && needed > 0 && !short && !weightsBad && !saving;

  async function submit() {
    if (!product) return;
    setSaving(true);
    try {
      const res = await createStockFromMelt(batch._id, {
        product_id: product._id,
        gross_weight: Number(gross),
        net_weight: netNum,
        stone_weight: stone ? Number(stone) : undefined,
        branch_id: branchId || undefined,
        location,
        hallmark: hallmark.trim() || undefined,
        fine_weight_used: override !== '' ? Number(override) : undefined,
      });
      toast.success(`Added ${res.item.unique_item_code} to inventory`);
      onDone(res.batch);
      setProduct(null); setQ(''); setGross(''); setNet(''); setStone(''); setHallmark(''); setOverride('');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-4 space-y-3">
      <p className="text-[11px] text-slate-500">Creates a new <b>available</b> stock item with its own code and barcode, and takes its gold from this pool.</p>

      {product ? (
        <div className="flex items-center justify-between rounded-lg bg-white border border-slate-100 px-3 py-2">
          <span className="text-sm font-bold text-slate-800">{product.name} <span className="text-xs text-slate-400">{product.metal_type} · {product.purity}</span></span>
          <button onClick={() => { setProduct(null); setResults([]); }} className="text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
      ) : (
        <>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the product to make (name or SKU)…" className={inputCls} />
          {q.trim() && results.length > 0 && (
            <div className="border border-slate-100 bg-white rounded-xl divide-y divide-slate-50 max-h-44 overflow-y-auto">
              {results.map(p => (
                <button key={p._id} onClick={() => { setProduct(p); setResults([]); }} className="w-full text-left px-3 py-2 hover:bg-slate-50">
                  <span className="text-sm font-bold text-slate-800">{p.name}</span>
                  <span className="ml-2 text-[11px] text-slate-400">{p.sku} · {p.purity}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div><label className={labelCls}>Gross (g)</label><input type="number" min={0} step="0.001" value={gross} onChange={e => setGross(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls}>Net metal (g)</label><input type="number" min={0} step="0.001" value={net} onChange={e => setNet(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls}>Stone (g)</label><input type="number" min={0} step="0.001" value={stone} onChange={e => setStone(e.target.value)} className={inputCls} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Branch</label>
          <select value={branchId} onChange={e => setBranchId(e.target.value)} className={inputCls}>
            <option value="">— none —</option>
            {branches.map(br => <option key={br._id} value={br._id}>{br.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls}>Location</label>
          <select value={location} onChange={e => setLocation(e.target.value as 'store' | 'warehouse')} className={inputCls}>
            <option value="store">Store</option>
            <option value="warehouse">Warehouse</option>
          </select>
        </div>
        <div><label className={labelCls}>Hallmark HUID (optional)</label><input value={hallmark} onChange={e => setHallmark(e.target.value)} className={inputCls} /></div>
        <div><label className={labelCls}>Pure gold override (g)</label><input type="number" min={0} step="0.001" value={override} onChange={e => setOverride(e.target.value)} placeholder="auto" className={inputCls} /></div>
      </div>

      <div className="rounded-lg bg-white border border-slate-100 px-3 py-2 text-xs space-y-1">
        <div className="flex justify-between text-slate-500"><span>Pure gold this piece needs</span><b className="text-slate-800">{product ? grams(needed) : '—'}</b></div>
        <div className="flex justify-between text-slate-500"><span>Pool after</span><b className={short ? 'text-red-600' : 'text-amber-700'}>{grams(batch.pool_balance - needed)}</b></div>
        {short && <p className="font-bold text-red-600">Not enough gold left in this pool.</p>}
        {weightsBad && <p className="font-bold text-red-600">Net + stone weight cannot exceed gross weight.</p>}
      </div>

      <button disabled={!canSubmit} onClick={submit} className={primaryBtn}>
        {saving && <Loader2 className="w-4 h-4 animate-spin" />} Add to inventory
      </button>
    </div>
  );
}

function Shell({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <div className="bg-white w-full max-w-xl h-full overflow-y-auto shadow-2xl p-6" onClick={e => e.stopPropagation()}>
        <div className="flex justify-end mb-2">
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'bad' | 'gold' }) {
  const color = tone === 'bad' ? 'text-red-600' : tone === 'gold' ? 'text-amber-700' : 'text-slate-900';
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</p>
      <p className={`text-base font-black mt-1 ${color}`}>{value}</p>
    </div>
  );
}
