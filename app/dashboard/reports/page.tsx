'use client';
import { useCallback, useEffect, useState } from 'react';
import { getReportSalesRegister, getReportSales, downloadReport, type SalesGroupBy } from '../../../lib/api';

type View = 'register' | SalesGroupBy;

const VIEWS: { key: View; label: string }[] = [
  { key: 'register', label: 'Sales Register' },
  { key: 'salesperson', label: 'By Sales Person' },
  { key: 'branch', label: 'By Branch' },
  { key: 'item', label: 'By Item' },
  { key: 'customer', label: 'By Customer' },
];

const inr = (n: number) => `₹${Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const day = (d: Date) => d.toISOString().slice(0, 10);

export default function ManagerReportsPage() {
  const [view, setView] = useState<View>('register');
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return day(d); });
  const [to, setTo] = useState(() => day(new Date()));
  const [rows, setRows] = useState<any[]>([]);
  const [totals, setTotals] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (view === 'register') {
        const r = await getReportSalesRegister({ from, to });
        setRows(r.rows ?? []);
        setTotals(r.totals ?? null);
      } else {
        const r = await getReportSales({ from, to, groupBy: view });
        setRows(r.rows ?? []);
        setTotals(null);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not load the report');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [view, from, to]);

  useEffect(() => { load(); }, [load]);

  async function exportFile(kind: 'excel' | 'pdf') {
    try {
      const base = view === 'register' ? '/reports/sales-register' : '/reports/sales';
      await downloadReport(`${base}/${kind}`, { from, to, groupBy: view === 'register' ? undefined : view }, `${view === 'register' ? 'sales-register' : `sales-by-${view}`}.${kind === 'excel' ? 'xlsx' : 'pdf'}`);
    } catch { setError('Download failed. Please try again.'); }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-black tracking-tight text-slate-900">Reports</h1>
        <p className="text-xs font-bold text-slate-400 mt-1 uppercase tracking-[0.2em]">Sales reports · export to Excel or PDF</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <button key={v.key} onClick={() => setView(v.key)}
            className={`px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest border transition-all ${view === v.key ? 'bg-[#7A1C2A] text-white border-[#7A1C2A]' : 'bg-white text-slate-500 border-slate-200 hover:border-[#7A1C2A]'}`}>
            {v.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-4 bg-white border border-slate-100 rounded-2xl p-4">
        <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">From
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="block mt-1 px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-800" />
        </label>
        <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">To
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="block mt-1 px-3 py-2 border border-slate-200 rounded-lg text-sm text-slate-800" />
        </label>
        <div className="flex gap-2 ml-auto">
          <button onClick={() => exportFile('excel')} className="px-4 py-2 rounded-lg border border-slate-200 text-[11px] font-black uppercase tracking-widest text-slate-600 hover:border-[#7A1C2A]">Excel</button>
          <button onClick={() => exportFile('pdf')} className="px-4 py-2 rounded-lg border border-slate-200 text-[11px] font-black uppercase tracking-widest text-slate-600 hover:border-[#7A1C2A]">PDF</button>
        </div>
      </div>

      {totals && view === 'register' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[['Net Revenue', totals.revenue], ['GST Collected', totals.gst], ['Cost', totals.cost], ['Profit', totals.profit]].map(([l, v]) => (
            <div key={l as string} className="bg-white border border-slate-100 rounded-2xl p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{l as string}</p>
              <p className="text-xl font-black text-slate-900 mt-1">{inr(v as number)}</p>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="bg-white border border-slate-100 rounded-2xl overflow-x-auto">
        {loading ? (
          <div className="flex h-48 items-center justify-center"><div className="w-10 h-10 border-4 border-[#7A1C2A]/20 border-t-[#7A1C2A] rounded-full animate-spin" /></div>
        ) : rows.length === 0 ? (
          <p className="py-16 text-center text-sm text-slate-400">No sales in this period.</p>
        ) : view === 'register' ? (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[10px] uppercase tracking-widest text-slate-400 border-b border-slate-100">
              {['Date', 'Item', 'Branch', 'Sales Person', 'Customer', 'Payment', 'Paid (incl. GST)', 'Net Revenue'].map((h) => <th key={h} className="px-4 py-3 whitespace-nowrap">{h}</th>)}
            </tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="border-b border-slate-50">
                <td className="px-4 py-3 whitespace-nowrap">{r.soldAt ? new Date(r.soldAt).toLocaleDateString('en-IN') : '—'}</td>
                <td className="px-4 py-3">{r.itemName}<span className="block text-[10px] text-slate-400">{r.sku}</span></td>
                <td className="px-4 py-3">{r.branch}</td>
                <td className="px-4 py-3">{r.salesperson}</td>
                <td className="px-4 py-3">{r.customerName}</td>
                <td className="px-4 py-3">{r.paymentMode || '—'}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">{inr(r.sellingPrice)}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">{inr(r.netRevenue)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-[10px] uppercase tracking-widest text-slate-400 border-b border-slate-100">
              <th className="px-4 py-3">Name</th><th className="px-4 py-3 text-right">Units</th><th className="px-4 py-3 text-right">Revenue</th>
            </tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="border-b border-slate-50">
                <td className="px-4 py-3">{r.key}</td>
                <td className="px-4 py-3 text-right">{r.count}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">{inr(r.revenue)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
