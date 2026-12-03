/**
 * RFC 4180 field escaping (quotes, commas, CR/LF). Line endings are LF so naive line-splitting
 * clients work too. No UTF-8 BOM (it would corrupt the first header for strict CSV parsers).
 *
 * Spreadsheet formula injection: text cells starting with = + - @ (or tab/CR) are prefixed with a
 * single quote so Excel does not evaluate them.
 */
export function csvField(value: string | null | undefined): string {
  let field = value ?? '';
  if (/^[=+\-@\t\r]/.test(field)) field = `'${field}`;
  if (/[",\r\n]/.test(field)) field = `"${field.replace(/"/g, '""')}"`;
  return field;
}

export function csvLine(cells: (string | null | undefined)[]): string {
  return cells.map(csvField).join(',');
}
