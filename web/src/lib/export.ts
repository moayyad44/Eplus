/** Numbers stay numbers in Excel (so you can sum and sort), except codes such as phone numbers or long IDs. */
const cellValue = (v: unknown): string | number | null => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'boolean') return v ? '✓' : '';
  const s = String(v);
  const t = s.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) {
    const isCode = /^-?0\d/.test(t) || (!t.includes('.') && t.replace('-', '').length > 9);
    if (!isCode) return Number(t);
  }
  return s;
};

/**
 * Downloads the table as an Excel workbook (.xlsx): right-to-left sheet, bold header row that stays on screen,
 * column widths fitted to the text, and amounts as real numbers.
 * (Kept the old name so every export button uses it.)
 */
export async function exportCsv<T>(filename: string, columns: { header: string; value: (r: T) => unknown }[], rows: T[]) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet('Sheet1', { views: [{ rightToLeft: document.dir !== 'ltr', state: 'frozen', ySplit: 1 }] });
  ws.addRow(columns.map((c) => c.header));
  for (const r of rows) ws.addRow(columns.map((c) => cellValue(c.value(r))));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: 'middle' };
  head.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F1F8' } }; });
  columns.forEach((c, i) => {
    let w = c.header.length;
    ws.getColumn(i + 1).eachCell({ includeEmpty: false }, (cell) => { w = Math.max(w, String(cell.value ?? '').length); });
    ws.getColumn(i + 1).width = Math.min(60, Math.max(8, w + 2));
  });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename.replace(/\.(csv|xlsx)$/i, '')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a print route in a new tab (print pages call window.print() once loaded). */
export const openPrint = (path: string) => window.open(`/print${path}`, '_blank', 'noopener');
