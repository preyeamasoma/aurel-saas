import PDFDocument from 'pdfkit';

export const formatMoney = (kobo, currency = 'NGN') => {
  const sign = kobo < 0 ? '-' : '';
  const a = Math.abs(kobo);
  return `${sign}${currency} ${Math.floor(a / 100).toLocaleString('en-US')}.${String(a % 100).padStart(2, '0')}`;
};

// cells starting with = + - @ can run as formulas in spreadsheets, so prefix them
export const csvCell = (v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv({ columns, rows }) {
  const value = (row, c) => (c.type === 'money' ? row[c.key] / 100 : row[c.key]);
  return '\uFEFF' + [columns.map((c) => csvCell(c.label)).join(','), ...rows.map((r) => columns.map((c) => csvCell(value(r, c))).join(','))].join('\r\n');
}

export function pdf(res, filename, draw, options = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, ...options });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.\-]/g, '_')}"` });
  doc.pipe(res);
  draw(doc);
  doc.end();
}

export function letterhead(doc, dealership, title) {
  doc.fillColor('#8a6a2a').font('Times-Bold').fontSize(20).text(dealership.name.toUpperCase());
  doc.fillColor('#555').font('Helvetica').fontSize(9).text([dealership.address, dealership.phone, dealership.email].filter(Boolean).join('  |  '));
  doc.moveDown().fillColor('#111').font('Helvetica-Bold').fontSize(14).text(title).moveDown(0.5);
}

export function table(doc, columns, rows) {
  const width = doc.page.width - 80;
  const col = width / columns.length;
  const line = (cells, bold) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const height = Math.max(...cells.map((c) => doc.heightOfString(c, { width: col - 6 }))) + 6;
    if (doc.y + height > doc.page.height - 40) doc.addPage();
    const y = doc.y;
    cells.forEach((c, i) => doc.fillColor('#111').text(c, 40 + i * col, y, { width: col - 6 }));
    doc.moveTo(40, y + height - 3).lineTo(40 + width, y + height - 3).strokeColor('#ddd').stroke();
    doc.x = 40;
    doc.y = y + height;
  };
  line(columns, true);
  rows.forEach((r) => line(r, false));
}
