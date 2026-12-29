// Bill arithmetic in integer paise. Prices are before tax; a discount is spread across lines before tax.
/** Each line's part of the discount. Cumulative rounding, so the parts add up to the discount exactly. */
export function discountShares(lines, discount) {
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  let used = 0, seen = 0;
  return lines.map(l => {
    seen += l.price * l.qty;
    const share = subtotal ? Math.round((discount * seen) / subtotal) - used : 0;
    used += share;
    return share;
  });
}

export function calcBill(lines, discount = 0) {
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  if (!Number.isInteger(discount) || discount < 0 || discount > subtotal) throw new Error('Discount must be between 0 and the subtotal');
  const byRate = new Map();
  const shares = discountShares(lines, discount);
  lines.forEach((l, i) => byRate.set(l.tax_rate, (byRate.get(l.tax_rate) || 0) + l.price * l.qty - shares[i]));
  const taxes = [...byRate].map(([rate, taxable]) => {
    const half = Math.round((taxable * rate) / 200);
    return { rate, taxable, cgst: half, sgst: half };
  });
  const tax = taxes.reduce((s, t) => s + t.cgst + t.sgst, 0);
  const exact = subtotal - discount + tax;
  const total = Math.round(exact / 100) * 100;
  return { subtotal, discount, tax, taxes, round_off: total - exact, total };
}

/** Indian financial year, April to March, e.g. "26-27". */
export function financialYear(d) {
  const y = d.getFullYear() - (d.getMonth() < 3 ? 1 : 0);
  return `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
}
