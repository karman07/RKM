'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { reverseCustomerAdvance, type CustomerAdvance } from '@/lib/api';

const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

/** An advance can only be reversed while nothing has been redeemed or deducted from it. */
export const canReverseAdvance = (a: CustomerAdvance) =>
  a.status === 'active' && !(a.amountRedeemed > 0) && !(a.amountForfeited > 0);

export default function ReverseAdvanceModal({
  advance, onClose, onReversed,
}: { advance: CustomerAdvance; onClose: () => void; onReversed: (updated: CustomerAdvance) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (reason.trim().length < 3) { toast.error('Please enter a reason for the reversal.'); return; }
    setBusy(true);
    try {
      const updated = await reverseCustomerAdvance(advance._id, reason.trim());
      toast.success('Advance reversed');
      onReversed(updated);
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'Could not reverse this advance');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl space-y-4" onClick={e => e.stopPropagation()}>
        <div>
          <h3 className="text-lg font-black text-slate-900">Reverse advance received</h3>
          <p className="text-xs font-semibold text-slate-500 mt-1">
            {advance.customerName} · {inr(advance.amount)} · {new Date(advance.createdAt).toLocaleDateString('en-IN')}
          </p>
        </div>
        <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-100 text-[11px] font-bold text-amber-800 leading-relaxed">
          This cancels the receipt and removes it from advance totals and the customer&apos;s balance. The record stays for audit.
          Hand the {inr(advance.amount)} back to the customer separately. This cannot be undone.
        </div>
        <textarea
          value={reason} onChange={e => setReason(e.target.value)} rows={3} autoFocus
          placeholder="Reason for reversal (required)"
          className="w-full px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-red-400 resize-none"
        />
        <div className="flex gap-3">
          <button onClick={onClose} disabled={busy} className="flex-1 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
          <button onClick={submit} disabled={busy} className="flex-1 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
            {busy ? 'Reversing…' : 'Reverse Advance'}
          </button>
        </div>
      </div>
    </div>
  );
}
