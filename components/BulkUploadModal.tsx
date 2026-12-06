'use client';
import { useState } from 'react';
import Modal from '@/components/Modal';
import {
  downloadProductImportTemplate, bulkImportProducts, bulkUploadProductImages,
  type BulkImportResult, type BulkImagesResult,
} from '@/lib/api';

const IMAGE_BATCH = 40; // files per request, keeps each upload small

export default function BulkUploadModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null);
  const [imageResult, setImageResult] = useState<BulkImagesResult | null>(null);
  const [progress, setProgress] = useState('');

  async function onImportFile(file?: File) {
    if (!file) return;
    setBusy(true); setError(''); setImportResult(null);
    try {
      setImportResult(await bulkImportProducts(file));
      onDone();
    } catch (e: any) { setError(e?.message || 'Import failed'); }
    finally { setBusy(false); }
  }

  async function onImages(list: FileList | null) {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    setBusy(true); setError(''); setImageResult(null);
    const total: BulkImagesResult = { matched: [], unmatched: [], total_files: 0 };
    try {
      for (let i = 0; i < files.length; i += IMAGE_BATCH) {
        setProgress(`Uploading ${Math.min(i + IMAGE_BATCH, files.length)} of ${files.length}…`);
        const r = await bulkUploadProductImages(files.slice(i, i + IMAGE_BATCH));
        total.matched.push(...r.matched);
        total.unmatched.push(...r.unmatched);
        total.total_files += r.total_files;
      }
      setImageResult(total);
      onDone();
    } catch (e: any) { setError(e?.message || 'Image upload failed'); }
    finally { setBusy(false); setProgress(''); }
  }

  const box = 'border border-slate-200 rounded-2xl p-5 space-y-3';
  const btn = 'inline-flex items-center px-4 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest cursor-pointer transition-all';

  return (
    <Modal open={open} onClose={onClose} title="Bulk Upload" width="max-w-2xl">
      <div className="space-y-5 text-sm text-slate-700">
        <div className={box}>
          <h3 className="font-black text-slate-900">1. Add many products from Excel / CSV</h3>
          <p className="text-xs text-slate-500">Download the template, fill one row per product, upload it. New products go live on the website and app straight away (use the Show Online switch to hide any).</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => downloadProductImportTemplate().catch(() => setError('Could not download the template'))} className={`${btn} border border-slate-300 text-slate-700 hover:border-blue-500`}>Download template</button>
            <label className={`${btn} bg-blue-600 text-white hover:bg-blue-700 ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
              Upload filled file
              <input type="file" accept=".xlsx,.csv" className="hidden" disabled={busy} onChange={(e) => { onImportFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
          {importResult && (
            <div className="text-xs space-y-1">
              <p className="font-bold text-emerald-700">{importResult.created} product(s) created{importResult.failed ? `, ${importResult.failed} row(s) skipped` : ''}.</p>
              {importResult.errors.length > 0 && (
                <ul className="max-h-32 overflow-y-auto text-red-600 list-disc pl-5">
                  {importResult.errors.map((er, i) => <li key={i}>Row {er.row}{er.name ? ` (${er.name})` : ''}: {er.error}</li>)}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className={box}>
          <h3 className="font-black text-slate-900">2. Upload photos for many SKUs at once</h3>
          <p className="text-xs text-slate-500">
            Name each photo after its SKU and select them all together: <b>GLD-RNG-064.jpg</b> is the main photo, <b>GLD-RNG-064_2.jpg</b>, <b>_3</b>… are the extra angles. Photos are matched to products automatically.
          </p>
          <label className={`${btn} bg-slate-900 text-white hover:bg-slate-700 ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            {progress || 'Select photos'}
            <input type="file" multiple accept="image/png,image/jpeg,image/webp" className="hidden" disabled={busy} onChange={(e) => { onImages(e.target.files); e.target.value = ''; }} />
          </label>
          {imageResult && (
            <div className="text-xs space-y-1">
              <p className="font-bold text-emerald-700">{imageResult.matched.reduce((n, m) => n + m.added, 0)} photo(s) added to {imageResult.matched.length} product(s).</p>
              {imageResult.unmatched.length > 0 && (
                <p className="text-red-600 max-h-24 overflow-y-auto">No product found for: {imageResult.unmatched.join(', ')}</p>
              )}
            </div>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  );
}
