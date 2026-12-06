/**
 * Server-side mirror of admin/manager's BillModal.tsx — same layout, same fields, same inline
 * styles as the "Tax Invoice" the frontend renders and turns into a PDF via html2canvas + jsPDF.
 * This is the ONE tax-invoice template the whole system uses; do not build a second one —
 * if the frontend template changes, mirror the change here too.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const puppeteer = require('puppeteer');

interface TaxEntry { name: string; percentage: number }

function fmt(n: number): string {
  return Math.round(n || 0).toLocaleString('en-IN');
}
/** Bills are in whole rupees — every amount is rounded once, here, so line items and totals always agree. */
const rs = (n: unknown): number => Math.round(Number(n) || 0);
function fmtDec(n: number, d = 3): string {
  return (n || 0).toFixed(d);
}

/** BIS jeweller registration number printed on every invoice (same for all branches). */
export const SHOP_CERTIFICATE_NO = 'HM/C-9790227910';

export function inWords(n: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const scales = ['', 'Thousand', 'Lakh', 'Crore'];
  if (n === 0) return 'Zero';
  const num = Math.round(n);
  function helper(x: number): string {
    if (x === 0) return '';
    if (x < 20) return ones[x] + ' ';
    if (x < 100) return tens[Math.floor(x / 10)] + ' ' + helper(x % 10);
    return ones[Math.floor(x / 100)] + ' Hundred ' + helper(x % 100);
  }
  const segs: number[] = [];
  let rem = num;
  segs.push(rem % 1000); rem = Math.floor(rem / 1000);
  segs.push(rem % 100); rem = Math.floor(rem / 100);
  segs.push(rem % 100); rem = Math.floor(rem / 100);
  segs.push(rem);
  let result = '';
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i] !== 0) result += helper(segs[i]) + (scales[i] ? scales[i] + ' ' : '');
  }
  return result.trim() + ' Only';
}

function friendlyPaymentMode(mode?: string | null): string {
  if (!mode) return 'CASH';
  if (mode === 'investment_balance') return 'INVESTMENT PLAN';
  if (mode === 'advance_balance') return 'ADVANCE PAYMENT';
  if (mode === 'gold_exchange') return 'OLD GOLD EXCHANGE';
  if (mode === 'previous_bill_adjustment') return 'PREVIOUS BILL ADJUSTMENT';
  return mode.toUpperCase().replace(/_/g, ' ');
}

export function esc(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const headCell = 'padding:7px 5px;text-align:right;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:0.4px;background:#f0f0f0;border-bottom:1.5px solid #000;white-space:nowrap;';
const headCellL = headCell + 'text-align:left;padding-left:12px;';
const cellR = 'padding:6px 5px;text-align:right;font-size:9px;';

/** Builds the exact print-ready HTML for a Tax Invoice — same content and inline styles as BillModal's #printable-bill. */
export function buildBillPrintHtml(items: any[], date: string, customerRecordId: string | null): string {
  const itemRows = items.map((item) => {
    const product = typeof item.product_id === 'object' ? item.product_id : null;
    const pb = item.pricing_breakdown ?? product?.pricing_breakdown;

    const metalPrice = rs(pb?.metal_price);
    const stonePrice = rs(pb?.stone_price);
    const makingCharge = rs(pb?.making_charges);
    const extraTotal = rs(pb?.extra_charges_total);
    const subtotal = pb?.subtotal != null ? rs(pb.subtotal) : (metalPrice + stonePrice + makingCharge + extraTotal);
    const productDiscount = rs(pb?.discount_amount);
    const listTaxable = pb?.taxable_amount != null ? rs(pb.taxable_amount) : (subtotal - productDiscount);
    const grossPrice = rs(pb?.final_price ?? item.selling_price);

    const rawTaxes: TaxEntry[] =
      Array.isArray(product?.taxes) && product.taxes.length > 0
        ? product.taxes
        : (() => {
            const pct = product?.tax_percentage ?? 3;
            const half = pct / 2;
            return [{ name: 'SGST', percentage: half }, { name: 'CGST', percentage: half }];
          })();

    // Admin + manager discounts are entered against the tax-inclusive price. Show them in the Scheme Disc column and take
    // them off the taxable value (GST is charged only on what the customer actually pays for), so the amount payable is unchanged.
    const adminDisAmt = rs(grossPrice * (Number(item.admin_discount) || 0) / 100);
    const mgrDisAmt = rs((grossPrice - grossPrice * (Number(item.admin_discount) || 0) / 100) * (Number(item.manager_discount) || 0) / 100);
    const taxRate = rawTaxes.reduce((sum, t) => sum + (Number(t.percentage) || 0), 0);
    const extraDiscount = rs((adminDisAmt + mgrDisAmt) / (1 + taxRate / 100));
    const discountAmt = productDiscount + extraDiscount;
    const taxable = Math.max(0, listTaxable - extraDiscount);

    const taxBreakdown = rawTaxes.map(t => ({
      name: t.name.toUpperCase(),
      percentage: t.percentage,
      amount: rs((taxable * t.percentage) / 100),
    }));
    const rowTotal = taxable + taxBreakdown.reduce((sum, t) => sum + t.amount, 0);

    const finalSelling = rs(item.selling_price ?? grossPrice);
    const itemSplits = item.payment_splits;
    const payable = Array.isArray(itemSplits) && itemSplits.length > 0
      ? itemSplits.reduce((s: number, sp: any) => s + rs(sp.amount), 0)
      : Math.max(0, finalSelling
          - rs(item.investment_redeemed) - rs(item.making_charges_discount)
          - rs(item.advance_redeemed) - rs(item.advance_making_charges_discount));

    return {
      item, product, pb,
      metalPrice, makingCharge,
      billableWeight: Number(pb?.billable_metal_weight) || Number(product?.net_weight) || 0,
      subtotal, discountAmt, productDiscount, taxable, grossPrice, rowTotal,
      taxBreakdown,
      // Admin discount applies to the item's list price; the manager's % applies on what's left.
      adminPct: Number(item.admin_discount) || 0,
      mgrPct: Number(item.manager_discount) || 0,
      adminDisAmt, mgrDisAmt,
      finalSelling, payable,
      netWeight: product?.net_weight ?? 0,
      grossWeight: product?.gross_weight ?? 0,
      stoneWeight: product?.stone_weight ?? 0,
      wastage: product?.wastage_percentage ?? 0,
      metalType: product?.metal_type ?? '-',
      purity: product?.purity ?? '-',
      makingType: product?.making_charge_type ?? 'fixed',
      makingRate: product?.making_charge_type === 'percentage'
        ? (product?.making_charge_percentage ?? 0)
        : (product?.making_charge_rate ?? product?.fixed_making_charge ?? 0),
      hsn: '71131910',
    };
  });

  const allTaxNames: string[] = [];
  itemRows.forEach(r => r.taxBreakdown.forEach(t => { if (!allTaxNames.includes(t.name)) allTaxNames.push(t.name); }));

  const totalGross = itemRows.reduce((a, r) => a + r.grossPrice, 0);
  const totalMaking = itemRows.reduce((a, r) => a + r.makingCharge, 0);
  const totalDisAmt = itemRows.reduce((a, r) => a + r.discountAmt, 0); // scheme + admin + manager, before tax
  const totalProductDiscount = itemRows.reduce((a, r) => a + r.productDiscount, 0);
  const totalRowTotal = itemRows.reduce((a, r) => a + r.rowTotal, 0);
  const totalAdminDis = itemRows.reduce((a, r) => a + r.adminDisAmt, 0);
  const totalMgrDis = itemRows.reduce((a, r) => a + r.mgrDisAmt, 0);
  // Show the % in the label only when every item on the bill carries the same one.
  const uniformPct = (pick: (r: (typeof itemRows)[number]) => number) => {
    const set = new Set(itemRows.map(pick));
    return set.size === 1 ? ` (${fmtDec([...set][0], 2).replace(/\.?0+$/, '')}%)` : '';
  };
  const adminPctLabel = uniformPct(r => r.adminPct);
  const mgrPctLabel = uniformPct(r => r.mgrPct);
  const taxTotals: Record<string, number> = {};
  allTaxNames.forEach(name => {
    taxTotals[name] = itemRows.reduce((s, r) => s + (r.taxBreakdown.find(t => t.name === name)?.amount ?? 0), 0);
  });
  const grandTotalTax = Object.values(taxTotals).reduce((s, v) => s + v, 0);
  const totalSubtotal = itemRows.reduce((a, r) => a + r.subtotal, 0);
  const totalTaxable = itemRows.reduce((a, r) => a + r.taxable, 0);

  const customer = items[0];
  const totalInvestmentRedeemed = items.reduce((s, it) => s + rs(it.investment_redeemed), 0);
  const totalMakingDiscount = items.reduce((s, it) => s + rs(it.making_charges_discount), 0);
  const totalAdvanceRedeemed = items.reduce((s, it) => s + rs(it.advance_redeemed), 0);
  const totalAdvanceMakingDiscount = items.reduce((s, it) => s + rs(it.advance_making_charges_discount), 0);

  const sharedPaymentSplits: { mode: string; amount: number; reference?: string }[] = customer?.payment_splits ?? [];
  const rawPayable = sharedPaymentSplits.length > 0
    ? sharedPaymentSplits.reduce((s, sp) => s + rs(sp.amount), 0)
    : itemRows.reduce((a, r) => a + r.payable, 0);
  // Bills are settled in whole rupees — round the payable off automatically and show the difference.
  const totalPayable = Math.round(rawPayable);
  const roundOff = totalPayable - rawPayable;
  const modeDisplay = sharedPaymentSplits.length > 1
    ? sharedPaymentSplits.map(sp => `${friendlyPaymentMode(sp.mode)} Rs.${fmt(sp.amount ?? 0)}`).join(' + ')
    : sharedPaymentSplits.length === 1
      ? friendlyPaymentMode(sharedPaymentSplits[0].mode)
      : friendlyPaymentMode(customer?.payment_mode);

  const invoiceNumber = customer?.sale_reference ?? null;
  const saleRef = invoiceNumber ?? customer?.unique_item_code ?? '-';

  const branchData = customer?.sold_at_branch_id && typeof customer.sold_at_branch_id === 'object' ? customer.sold_at_branch_id : null;
  const shopBranchName = branchData?.name ?? '';
  const shopAddress = [branchData?.address, branchData?.city, branchData?.state, branchData?.pincode ? `- ${branchData.pincode}` : null]
    .filter(Boolean).join(', ');
  const shopPhone = branchData?.phone ?? '';
  const shopGstin = branchData?.gstin ?? '';
  const shopEmail = branchData?.email ?? '';

  const customerIdLine = customerRecordId
    ? `<div>Customer ID: <span style="font-family:monospace;font-weight:700;">RKM${customerRecordId.slice(-8).toUpperCase()}</span></div>`
    : '';

  const itemsHtml = itemRows.map(row => `
    <tr style="border-bottom:1px solid #ddd;vertical-align:top;">
      <td style="padding:7px 5px 6px 12px;">
        <div style="font-weight:700;font-size:9.5px;line-height:1.3;">${esc(row.product?.name ?? 'Jewellery Item')}</div>
        <div style="color:#555;font-size:8px;margin-top:1px;">${esc(row.metalType.toUpperCase())} ${esc(row.purity)} &bull; SKU: ${esc(row.product?.sku ?? row.item.unique_item_code)}</div>
        <div style="color:#888;font-size:7.5px;">ID: ${esc(row.item.unique_item_code)}</div>
        ${row.item.hallmark ? `<div style="color:#888;font-size:7.5px;">Hallmark: ${esc(row.item.hallmark)}</div>` : ''}
        ${(row.adminPct > 0 || row.mgrPct > 0 || row.discountAmt > 0) ? `<div style="color:#7A1C2A;font-size:7.5px;font-weight:600;">Discount: ${[
          row.discountAmt > 0 ? `Scheme Rs.${fmt(row.discountAmt)}` : '',
          row.adminPct > 0 ? `${row.adminPct.toFixed(2)}% admin (Rs.${fmt(row.adminDisAmt)})` : '',
          row.mgrPct > 0 ? `${row.mgrPct.toFixed(2)}% manager (Rs.${fmt(row.mgrDisAmt)})` : '',
        ].filter(Boolean).join(' + ')}</div>` : ''}
      </td>
      <td style="${cellR}text-align:left;font-size:8px;color:#444;">${row.hsn}</td>
      <td style="${cellR}text-align:center;font-weight:600;">1N</td>
      <td style="${cellR}">${fmtDec(row.grossWeight)}</td>
      <td style="${cellR}">${fmtDec(row.stoneWeight)}</td>
      <td style="${cellR}">${fmtDec(row.netWeight)}</td>
      <td style="${cellR}">
        <div style="font-weight:600;">Rs.${fmt(row.metalPrice)}</div>
        ${row.wastage > 0 ? `<div style="font-size:7.5px;color:#666;">${row.wastage}% wastage</div>` : ''}
      </td>
      <td style="${cellR}">
        <div style="font-weight:600;">Rs.${fmt(row.makingCharge)}</div>
        <div style="font-size:7.5px;color:#666;">${row.makingType === 'per_gram' ? `Rs.${fmt(row.makingRate)}/g` : row.makingType === 'percentage' ? `${row.makingRate}% of metal` : 'Fixed'}</div>
      </td>
      <td style="${cellR}">${row.wastage > 0 ? `${row.wastage}%` : '-'}</td>
      <td style="${cellR}">${row.discountAmt > 0 ? `<span style="font-weight:600;">Rs.${fmt(row.discountAmt)}</span>` : '<span style="color:#aaa;">-</span>'}</td>
      <td style="${cellR}font-weight:700;">Rs.${fmt(row.taxable)}</td>
      ${allTaxNames.map(name => {
        const te = row.taxBreakdown.find(t => t.name === name);
        return `<td style="${cellR}">${te ? `<div style="font-size:7.5px;color:#555;">${fmtDec(te.percentage, 2)}%</div><div style="font-weight:600;">Rs.${fmt(te.amount)}</div>` : '<span style="color:#bbb;">-</span>'}</td>`;
      }).join('')}
      <td style="${cellR}font-weight:700;font-size:10px;padding-right:12px;">Rs.${fmt(row.rowTotal)}</td>
    </tr>`).join('');

  // Everything knocked off the price: scheme + admin + manager discounts and the making-charge waivers.
  const totalSavings = totalProductDiscount + totalAdminDis + totalMgrDis + totalMakingDiscount + totalAdvanceMakingDiscount;

  const summaryRows = ([
    { label: 'Gross Product Value', value: `Rs.${fmt(totalSubtotal)}` },
    totalDisAmt > 0 ? { label: 'Product / Scheme Discount', value: `- Rs.${fmt(totalDisAmt)}` } : null,
    { label: 'Taxable Value', value: `Rs.${fmt(totalTaxable)}` },
    { label: 'Total Tax (GST)', value: `Rs.${fmt(grandTotalTax)}` },
    totalInvestmentRedeemed > 0 ? { label: 'Investment Balance Applied', value: `- Rs.${fmt(totalInvestmentRedeemed)}`, color: '#7A1C2A' } : null,
    totalMakingDiscount > 0 ? { label: 'Making Charges Discount (Scheme)', value: `- Rs.${fmt(totalMakingDiscount)}`, color: '#7A1C2A' } : null,
    totalAdvanceRedeemed > 0 ? { label: 'Advance Payment Applied', value: `- Rs.${fmt(totalAdvanceRedeemed)}`, color: '#7A1C2A' } : null,
    totalAdvanceMakingDiscount > 0 ? { label: 'Making Charges Discount (Advance)', value: `- Rs.${fmt(totalAdvanceMakingDiscount)}`, color: '#7A1C2A' } : null,
    Math.abs(roundOff) >= 1 ? { label: 'Round Off', value: `${roundOff > 0 ? '+' : '-'} Rs.${fmt(Math.abs(roundOff))}` } : null,
  ].filter(Boolean) as { label: string; value: string; color?: string }[])
    .map(row => `
      <div style="display:flex;justify-content:space-between;padding:2.5px 0;border-bottom:1px solid #eee;">
        <span style="color:${row.color ?? '#555'};">${row.label}</span>
        <span style="color:${row.color ?? 'inherit'};">${row.value}</span>
      </div>`).join('');

  const paymentRowsHtml = (() => {
    if (Array.isArray(sharedPaymentSplits) && sharedPaymentSplits.length > 0) {
      return sharedPaymentSplits.map(s => `
        <tr style="border-bottom:1px dotted #eee;">
          <td style="padding:4px 0;font-weight:700;">${friendlyPaymentMode(s.mode)}</td>
          <td style="padding:4px 0;color:#555;font-family:monospace;font-size:8.5px;">${esc(s.reference || saleRef)}</td>
          <td style="padding:4px 0;text-align:right;font-weight:700;">Rs.${fmt(s.amount ?? 0)}</td>
        </tr>`).join('');
    }
    return `
      <tr>
        <td style="padding:4px 0;font-weight:700;">${friendlyPaymentMode(customer?.payment_mode)}</td>
        <td style="padding:4px 0;color:#555;font-family:monospace;font-size:9px;">${esc(saleRef)}</td>
        <td style="padding:4px 0;text-align:right;font-weight:700;">Rs.${fmt(totalPayable)}</td>
      </tr>`;
  })();

  // Rate & making-charge breakup so the customer can see the discount they were given.
  const rateRows = itemRows.map(r => {
    const rate = r.billableWeight > 0 ? r.metalPrice / r.billableWeight : 0;
    const itemMakingWaiver = rs(r.item.making_charges_discount) + rs(r.item.advance_making_charges_discount);
    const makingDiscount = Math.min(
      r.makingCharge,
      itemMakingWaiver + (r.subtotal > 0 ? (r.discountAmt * r.makingCharge) / r.subtotal : 0),
    );
    return { name: r.product?.name ?? r.item.name ?? '-', rate, fixedMaking: r.makingCharge, makingDiscount, discountedMaking: Math.max(0, r.makingCharge - makingDiscount) };
  });
  const rateBreakupHtml = rateRows.some(r => r.fixedMaking > 0 || r.rate > 0) ? `
  <div style="border-top:1.5px solid #000;padding:8px 16px;font-size:9px;">
    <div style="font-weight:700;text-transform:uppercase;letter-spacing:1.5px;font-size:8px;color:#333;margin-bottom:6px;">Gold Rate &amp; Making Charges</div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr style="border-bottom:1px solid #ddd;color:#666;">
        <th style="text-align:left;padding:3px 0;font-weight:600;">Item</th>
        <th style="text-align:right;padding:3px 0;font-weight:600;">Current Rate (Rs./g)</th>
        <th style="text-align:right;padding:3px 0;font-weight:600;">Fixed Making (Rs.)</th>
        <th style="text-align:right;padding:3px 0;font-weight:600;">Making Discount (Rs.)</th>
        <th style="text-align:right;padding:3px 0;font-weight:600;">Discounted Making (Rs.)</th>
      </tr></thead>
      <tbody>${rateRows.map(r => `
        <tr style="border-bottom:1px dotted #eee;">
          <td style="padding:4px 0;">${esc(r.name)}</td>
          <td style="padding:4px 0;text-align:right;">${r.rate > 0 ? fmt(r.rate) : '-'}</td>
          <td style="padding:4px 0;text-align:right;">${fmt(r.fixedMaking)}</td>
          <td style="padding:4px 0;text-align:right;color:#7A1C2A;">${r.makingDiscount > 0 ? '- ' + fmt(r.makingDiscount) : '-'}</td>
          <td style="padding:4px 0;text-align:right;font-weight:700;">${fmt(r.discountedMaking)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>` : '';

  // Old gold given in exchange and any earlier-bill credit used, with the details recorded at billing time.
  const adjustmentSplits = sharedPaymentSplits.filter(sp => ['gold_exchange', 'previous_bill_adjustment'].includes(sp.mode) && rs(sp.amount) > 0);
  const adjustmentHtml = adjustmentSplits.length > 0 ? `
  <div style="border-top:1.5px solid #000;padding:8px 16px;font-size:9px;">
    <div style="font-weight:700;text-transform:uppercase;letter-spacing:1.5px;font-size:8px;color:#333;margin-bottom:6px;">Old Gold &amp; Previous Bill Adjustment</div>
    <table style="width:100%;border-collapse:collapse;">
      <thead><tr style="border-bottom:1px solid #ddd;color:#666;">
        <th style="text-align:left;padding:3px 0;font-weight:600;">Adjustment</th>
        <th style="text-align:left;padding:3px 0;font-weight:600;">Details</th>
        <th style="text-align:right;padding:3px 0;font-weight:600;">Amount Adjusted (Rs.)</th>
      </tr></thead>
      <tbody>${adjustmentSplits.map(sp => `
        <tr style="border-bottom:1px dotted #eee;">
          <td style="padding:4px 0;font-weight:700;">${sp.mode === 'gold_exchange' ? 'Old Gold' : 'Previous Bill'}</td>
          <td style="padding:4px 0;color:#555;">${esc(sp.reference || '-')}</td>
          <td style="padding:4px 0;text-align:right;font-weight:700;">- Rs.${fmt(sp.amount ?? 0)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
    <div style="margin-top:6px;display:flex;justify-content:space-between;font-weight:700;border-top:1px solid #ddd;padding-top:5px;">
      <span>Final Payable After Adjustments</span><span>Rs.${fmt(totalPayable)}</span>
    </div>
  </div>` : '';

  const taxBreakupHtml = allTaxNames.map(name => {
    const pct = itemRows[0]?.taxBreakdown.find(t => t.name === name)?.percentage ?? 0;
    return `<span>${name} @ ${fmtDec(pct, 2)}% = Rs.${fmt(taxTotals[name] ?? 0)}</span>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Tax Invoice</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Arial", "Helvetica Neue", sans-serif; font-size: 10px; color: #000; background: #fff; }
    table { border-collapse: collapse; }
    img { max-width: 100%; display: block; }
  </style>
</head>
<body>
<div id="printable-bill" style="font-family:'Arial','Helvetica Neue',sans-serif;font-size:10px;color:#000;border:1.5px solid #000;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:12px 16px 10px;border-bottom:2px solid #000;">
    <div>
      <div style="font-size:22px;font-weight:900;letter-spacing:3px;font-family:'Georgia',serif;">RKM JEWELLERS</div>
      <div style="font-size:8px;letter-spacing:2px;color:#555;margin-bottom:4px;">FINE JEWELLERY &bull; EST. 2005${shopBranchName ? ` &bull; ${esc(shopBranchName.toUpperCase())} BRANCH` : ''}</div>
      <div style="font-size:9px;line-height:1.7;color:#333;">
        ${shopAddress ? `<div>${esc(shopAddress)}</div>` : ''}
        <div>${shopPhone ? `<span>Phone: ${esc(shopPhone)}</span>` : ''}${shopPhone && shopGstin ? ' | ' : ''}${shopGstin ? `<span>GSTIN: ${esc(shopGstin)}</span>` : ''}</div>
        <div>Certificate No: ${esc(SHOP_CERTIFICATE_NO)}</div>
      </div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:20px;font-weight:900;letter-spacing:2px;">TAX INVOICE</div>
      <div style="font-size:9px;line-height:1.7;color:#333;margin-top:4px;">
        <div style="background:#000;color:#fff;padding:3px 10px;display:inline-block;margin-bottom:4px;letter-spacing:1.5px;font-weight:900;font-size:10px;">${invoiceNumber ? `INVOICE NO: ${esc(invoiceNumber)}` : `REF: ${esc(saleRef)}`}</div>
        <div><b>Date:</b> ${esc(date)}</div>
        <div><b>Mode:</b> ${esc(modeDisplay)}</div>
      </div>
      <div style="margin-top:6px;padding:2px 10px;background:#fff;color:#000;border:1px solid #000;font-size:8px;font-weight:700;display:inline-block;letter-spacing:1.5px;">CUSTOMER COPY</div>
    </div>
  </div>

  <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1.5px solid #000;">
    <div style="padding:8px 16px;border-right:1px solid #ccc;">
      <div style="font-size:8px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:3px;">Customer Details</div>
      <div style="font-weight:700;font-size:11px;margin-bottom:2px;">${esc(customer?.sold_customer_name ?? 'Walk-in Customer')}</div>
      <div style="font-size:9px;line-height:1.65;color:#333;">
        ${customerIdLine}
        ${customer?.sold_customer_phone ? `<div>Phone: ${esc(customer.sold_customer_phone)}</div>` : ''}
        ${customer?.sold_customer_email ? `<div>Email: ${esc(customer.sold_customer_email)}</div>` : ''}
        ${customer?.old_gold_reference ? `<div>Old Gold Ref: <span style="font-family:monospace;font-weight:700;">${esc(customer.old_gold_reference)}</span></div>` : ''}
        ${customer?.shipping_address
          ? `<div>${esc(customer.shipping_address)}, ${esc(customer.shipping_city)}, ${esc(customer.shipping_state)} - ${esc(customer.shipping_pincode)}</div>`
          : `<div style="color:#777;">Store Collection</div>`}
      </div>
    </div>
    <div style="padding:8px 16px;">
      <div style="font-size:8px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:3px;">Sale Info</div>
      <div style="font-size:9px;line-height:1.65;color:#333;">
        <div><b>Invoice No:</b> <span style="font-weight:900;color:#000;">${esc(saleRef)}</span></div>
        <div><b>Items:</b> ${items.length}N &nbsp;|&nbsp; <b>Channel:</b> ${esc(customer?.sale_channel ?? 'store')}</div>
        ${customer?.is_emi ? `<div><b>EMI:</b> ${customer.emi_tenure_months}m via ${esc(customer.emi_provider)} (Down: Rs.${fmt(customer.emi_down_payment ?? 0)})</div>` : ''}
        ${shopBranchName ? `<div><b>Branch:</b> ${esc(shopBranchName)}</div>` : ''}
        ${(() => { const staff = (customer?.sold_by_user_ids?.length ? customer.sold_by_user_ids : [customer?.sold_by_user_id]).filter((u: any) => u && typeof u === 'object' && u.name).map((u: any) => u.name); return staff.length ? `<div><b>Staff:</b> ${esc(staff.join(' & '))}</div>` : ''; })()}
      </div>
    </div>
  </div>

  <div style="overflow-x:auto;width:100%;">
    <table style="width:100%;border-collapse:collapse;table-layout:auto;">
      <thead>
        <tr>
          <th style="${headCellL}width:20%;">Variant / Product</th>
          <th style="${headCell}width:6%;">HSN</th>
          <th style="${headCell}width:3%;">Qty</th>
          <th style="${headCell}">Gross Wt (G)</th>
          <th style="${headCell}">Stone Wt (G)</th>
          <th style="${headCell}">Net Metal (G)</th>
          <th style="${headCell}">Metal Value (Rs.)</th>
          <th style="${headCell}">Making (Rs.)</th>
          <th style="${headCell}">Wastage%</th>
          <th style="${headCell}">Scheme Disc (Rs.)</th>
          <th style="${headCell}">Taxable (Rs.)</th>
          ${allTaxNames.map(n => `<th style="${headCell}">${n}</th>`).join('')}
          <th style="${headCell}padding-right:12px;">Total (Rs.)</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
      <tfoot>
        <tr style="background:#f0f0f0;font-weight:700;border-top:1.5px solid #000;font-size:9px;">
          <td style="padding:5px 5px 5px 12px;">Total</td>
          <td></td>
          <td style="text-align:center;">${items.length}N</td>
          <td style="${cellR}">${fmtDec(itemRows.reduce((a, r) => a + r.grossWeight, 0))}</td>
          <td style="${cellR}">${fmtDec(itemRows.reduce((a, r) => a + r.stoneWeight, 0))}</td>
          <td style="${cellR}">${fmtDec(itemRows.reduce((a, r) => a + r.netWeight, 0))}</td>
          <td style="${cellR}">Rs.${fmt(itemRows.reduce((a, r) => a + r.metalPrice, 0))}</td>
          <td style="${cellR}">Rs.${fmt(totalMaking)}</td>
          <td></td>
          <td style="${cellR}">Rs.${fmt(totalDisAmt)}</td>
          <td style="${cellR}font-weight:700;">Rs.${fmt(itemRows.reduce((a, r) => a + r.taxable, 0))}</td>
          ${allTaxNames.map(n => `<td style="${cellR}">Rs.${fmt(taxTotals[n] ?? 0)}</td>`).join('')}
          <td style="${cellR}padding-right:12px;">Rs.${fmt(totalRowTotal)}</td>
        </tr>
      </tfoot>
    </table>
  </div>

  ${rateBreakupHtml}
  ${adjustmentHtml}

  <div style="border-top:1.5px solid #000;display:grid;grid-template-columns:1fr 1fr;font-size:9.5px;">
    <div style="padding:10px 16px;border-right:1px solid #ccc;">
      <div style="font-weight:700;text-transform:uppercase;letter-spacing:1.5px;font-size:8px;color:#333;margin-bottom:6px;">Payment Details</div>
      <table style="width:100%;border-collapse:collapse;font-size:9px;">
        <thead>
          <tr style="border-bottom:1px solid #ddd;color:#666;">
            <th style="text-align:left;padding:3px 0;font-weight:600;">Mode</th>
            <th style="text-align:left;padding:3px 0;font-weight:600;">Reference / TXN</th>
            <th style="text-align:right;padding:3px 0;font-weight:600;">Amount (Rs.)</th>
          </tr>
        </thead>
        <tbody>${paymentRowsHtml}</tbody>
      </table>
      <div style="margin-top:8px;display:flex;justify-content:space-between;font-weight:700;border-top:1px solid #ddd;padding-top:6px;">
        <span>Total Amount Paid</span>
        <span>Rs.${fmt(totalPayable)}</span>
      </div>
      <div style="margin-top:8px;padding:5px 0;border-top:1px solid #eee;font-size:8.5px;color:#444;">
        <div style="font-weight:700;text-transform:uppercase;letter-spacing:1px;font-size:8px;color:#333;margin-bottom:3px;">GST Breakup</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px 16px;">
          ${taxBreakupHtml}
          <span style="font-weight:700;">Total Tax = Rs.${fmt(grandTotalTax)}</span>
        </div>
      </div>
    </div>
    <div style="padding:10px 16px;">
      <div style="font-weight:700;text-transform:uppercase;letter-spacing:1.5px;font-size:8px;color:#333;margin-bottom:6px;">Invoice Summary</div>
      <div style="font-size:9.5px;">${summaryRows}</div>
      <div style="margin-top:8px;padding:10px 14px;background:#fff;color:#000;border:1px solid #000;border-radius:2px;">
        <div style="display:flex;justify-content:space-between;font-weight:900;font-size:14px;">
          <span>Total Amount to Pay</span>
          <span>Rs.${fmt(totalPayable)}</span>
        </div>
        <div style="margin-top:4px;font-size:8px;color:#333;font-style:italic;">Rupees ${inWords(totalPayable)}</div>
      </div>
      ${totalSavings > 0 ? `<div style="margin-top:6px;padding:5px 10px;border:1px dashed #7A1C2A;color:#7A1C2A;font-weight:700;font-size:9.5px;display:flex;justify-content:space-between;"><span>Total Discount / You Saved</span><span>Rs.${fmt(totalSavings)}</span></div>` : ''}
    </div>
  </div>

  <div style="padding:7px 16px 12px;border-top:1.5px solid #000;display:flex;justify-content:space-between;align-items:flex-end;font-size:8.5px;color:#555;">
    <div style="font-size:8px;color:#444;line-height:1.7;">
      ${shopAddress ? `<div>${esc(shopAddress)}</div>` : ''}
      ${shopPhone ? `<div>Ph: ${esc(shopPhone)}</div>` : ''}
      ${shopEmail ? `<div>Email: ${esc(shopEmail)}</div>` : ''}
      ${shopGstin ? `<div>GSTIN: ${esc(shopGstin)}</div>` : ''}
      <div>Certificate No: ${esc(SHOP_CERTIFICATE_NO)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-weight:700;font-size:9.5px;color:#000;">RKM JEWELLERS${shopBranchName ? ` &mdash; ${esc(shopBranchName)}` : ''}</div>
      <div style="margin-top:24px;border-top:1px solid #999;padding-top:2px;">Authorised Signatory</div>
      <div style="margin-top:3px;color:#aaa;">E&amp;OE | See Overleaf</div>
    </div>
  </div>
</div>
</body>
</html>`;
}

/**
 * Order receipt for an online order — same branding, fonts, and fixed (non-responsive, no
 * @media/vw/% units) desktop-style layout as buildBillPrintHtml above, rendered through the
 * same renderBillPdf() pipeline, but built from OnlineOrder's own fields (no per-item
 * weight/HSN/GST breakdown exists for online orders, unlike in-store jewellery sales).
 */
export function buildOnlineOrderInvoiceHtml(order: any): string {
  const date = new Date(order.createdAt || Date.now()).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const items = Array.isArray(order.items) ? order.items : [];

  const itemsHtml = items.map((item: any) => `
    <tr style="border-bottom:1px solid #ddd;vertical-align:top;">
      <td style="padding:7px 5px 6px 12px;">
        <div style="font-weight:700;font-size:9.5px;line-height:1.3;">${esc(item.name)}</div>
      </td>
      <td style="${cellR}text-align:center;font-weight:600;">${esc(item.quantity)}</td>
      <td style="${cellR}">Rs.${fmt(item.price)}</td>
      <td style="${cellR}font-weight:700;font-size:10px;padding-right:12px;">Rs.${fmt((item.price || 0) * (item.quantity || 0))}</td>
    </tr>`).join('');

  const deliveryLine = [order.delivery_address, order.delivery_city, order.delivery_state, order.delivery_pincode]
    .filter(Boolean).join(', ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Order Receipt</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: "Arial", "Helvetica Neue", sans-serif; font-size: 10px; color: #000; background: #fff; }
    table { border-collapse: collapse; }
    img { max-width: 100%; display: block; }
  </style>
</head>
<body>
<div id="printable-bill" style="font-family:'Arial','Helvetica Neue',sans-serif;font-size:10px;color:#000;border:1.5px solid #000;">
  <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:12px 16px 10px;border-bottom:2px solid #000;">
    <div>
      <div style="font-size:22px;font-weight:900;letter-spacing:3px;font-family:'Georgia',serif;">RKM JEWELLERS</div>
      <div style="font-size:8px;letter-spacing:2px;color:#555;margin-bottom:4px;">FINE JEWELLERY &bull; EST. 2005 &bull; ONLINE STORE</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:20px;font-weight:900;letter-spacing:2px;">ORDER RECEIPT</div>
      <div style="font-size:9px;line-height:1.7;color:#333;margin-top:4px;">
        <div style="background:#000;color:#fff;padding:3px 10px;display:inline-block;margin-bottom:4px;letter-spacing:1.5px;font-weight:900;font-size:10px;">ORDER NO: ${esc(order.order_number)}</div>
        <div><b>Date:</b> ${esc(date)}</div>
        <div><b>Payment:</b> ${esc((order.payment_status || '').toUpperCase())}</div>
      </div>
      <div style="margin-top:6px;padding:2px 10px;background:#fff;color:#000;border:1px solid #000;font-size:8px;font-weight:700;display:inline-block;letter-spacing:1.5px;">CUSTOMER COPY</div>
    </div>
  </div>

  <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1.5px solid #000;">
    <div style="padding:8px 16px;border-right:1px solid #ccc;">
      <div style="font-size:8px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:3px;">Customer Details</div>
      <div style="font-weight:700;font-size:11px;margin-bottom:2px;">${esc(order.customer_name)}</div>
      <div style="font-size:9px;line-height:1.65;color:#333;">
        ${order.customer_phone ? `<div>Phone: ${esc(order.customer_phone)}</div>` : ''}
        ${order.customer_email ? `<div>Email: ${esc(order.customer_email)}</div>` : ''}
      </div>
    </div>
    <div style="padding:8px 16px;">
      <div style="font-size:8px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:3px;">Delivery Address</div>
      <div style="font-size:9px;line-height:1.65;color:#333;">
        ${deliveryLine ? `<div>${esc(deliveryLine)}</div>` : '<div style="color:#777;">Not specified</div>'}
      </div>
    </div>
  </div>

  <div style="overflow-x:auto;width:100%;">
    <table style="width:100%;border-collapse:collapse;table-layout:auto;">
      <thead>
        <tr>
          <th style="${headCellL}width:60%;">Item</th>
          <th style="${headCell}">Qty</th>
          <th style="${headCell}">Unit Price (Rs.)</th>
          <th style="${headCell}padding-right:12px;">Amount (Rs.)</th>
        </tr>
      </thead>
      <tbody>${itemsHtml}</tbody>
    </table>
  </div>

  <div style="border-top:1.5px solid #000;padding:10px 16px;display:flex;justify-content:flex-end;">
    <div style="width:280px;font-size:9.5px;">
      <div style="display:flex;justify-content:space-between;padding:2.5px 0;border-bottom:1px solid #eee;">
        <span>Subtotal</span><span>Rs.${fmt(order.subtotal)}</span>
      </div>
      ${order.discount_amount > 0 ? `<div style="display:flex;justify-content:space-between;padding:2.5px 0;border-bottom:1px solid #eee;color:#7A1C2A;">
        <span>Coupon${order.coupon_code ? ` (${esc(order.coupon_code)})` : ''}</span><span>- Rs.${fmt(order.discount_amount)}</span>
      </div>` : ''}
      <div style="display:flex;justify-content:space-between;padding:2.5px 0;border-bottom:1px solid #eee;">
        <span>Delivery Charge</span><span>${order.delivery_charge > 0 ? `Rs.${fmt(order.delivery_charge)}` : 'Free'}</span>
      </div>
      ${Math.abs(rs(order.total) - (rs(order.subtotal) - rs(order.discount_amount) + rs(order.delivery_charge))) >= 1 ? `<div style="display:flex;justify-content:space-between;padding:2.5px 0;border-bottom:1px solid #eee;">
        <span>Round Off</span><span>${rs(order.total) - (rs(order.subtotal) - rs(order.discount_amount) + rs(order.delivery_charge)) > 0 ? '+' : '-'} Rs.${fmt(Math.abs(rs(order.total) - (rs(order.subtotal) - rs(order.discount_amount) + rs(order.delivery_charge))))}</span>
      </div>` : ''}
      <div style="margin-top:8px;padding:10px 14px;background:#fff;color:#000;border:1px solid #000;border-radius:2px;">
        <div style="display:flex;justify-content:space-between;font-weight:900;font-size:14px;">
          <span>Total Amount</span>
          <span>Rs.${fmt(Math.round(order.total))}</span>
        </div>
        <div style="margin-top:4px;font-size:8px;color:#333;font-style:italic;">Rupees ${inWords(Math.round(order.total))}</div>
      </div>
      ${order.discount_amount > 0 ? `<div style="margin-top:6px;padding:5px 10px;border:1px dashed #7A1C2A;color:#7A1C2A;font-weight:700;font-size:9.5px;display:flex;justify-content:space-between;"><span>Total Discount / You Saved</span><span>Rs.${fmt(order.discount_amount)}</span></div>` : ''}
    </div>
  </div>

  <div style="padding:7px 16px 12px;border-top:1.5px solid #000;display:flex;justify-content:space-between;align-items:flex-end;font-size:8.5px;color:#555;">
    <div style="font-size:8px;color:#444;line-height:1.7;">
      <div>RKM Jewellers Online Store</div>
      <div>Certificate No: ${esc(SHOP_CERTIFICATE_NO)}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-weight:700;font-size:9.5px;color:#000;">RKM JEWELLERS</div>
      <div style="margin-top:3px;color:#aaa;">E&amp;OE | Computer-generated receipt</div>
    </div>
  </div>
</div>
</body>
</html>`;
}

/** Renders the invoice HTML to a PDF buffer, matching BillModal's print settings (A4 landscape, 6mm margin). */
export async function renderBillPdf(html: string, opts: { landscape?: boolean } = {}): Promise<Buffer> {
  // On servers where Puppeteer's own Chromium download isn't available (missing unzip,
  // restricted network, etc.), point PUPPETEER_EXECUTABLE_PATH at a system-installed
  // Chromium/Chrome binary instead — see backend/.env for setup notes.
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || undefined;
  const browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({
      format: 'A4',
      landscape: opts.landscape ?? true,
      margin: { top: '6mm', bottom: '6mm', left: '6mm', right: '6mm' },
      printBackground: true,
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
