export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  gapBefore?: number;
}

function ascii(value: string): string {
  return value
    .replace(/₦/g, 'NGN ')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e]/g, ' ')
    .slice(0, 140);
}

function escapePdf(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/** Vector drawing of the bundled local VocalHive logo mark (no remote image URL). */
function logoMark(): string {
  return [
    '0.043 0.122 0.294 rg 500 760 44 44 re f',
    '0.961 0.651 0.137 RG 2 w',
    '522 806 m 510 799 l 510 785 l 522 778 l 534 785 l 534 799 l h s',
    '0.231 0.510 0.961 rg 517 787 10 15 re f',
    '1 1 1 RG 1.5 w',
    '512 790 m 512 784 516 780 522 780 c 528 780 532 784 532 790 c s',
    '522 780 m 522 776 l 518 774 m 526 774 l s',
  ].join('\n');
}

function contentStream(lines: PdfLine[], showLogo: boolean): string {
  const parts: string[] = [];
  if (showLogo) parts.push(logoMark());
  let y = 786;
  for (const line of lines) {
    const size = line.size ?? 9.5;
    y -= line.gapBefore ?? 0;
    if (y < 46) break;
    const font = line.bold ? '/F2' : '/F1';
    parts.push(`BT ${font} ${size} Tf 52 ${y} Td (${escapePdf(ascii(line.text))}) Tj ET`);
    y -= size + 4.5;
  }
  return parts.join('\n');
}

/** Build a simple multi-page PDF with local vector branding. */
export function buildPdf(lines: PdfLine[]): Buffer {
  const pageHeight = 842;
  const usable = 690;
  const pages: PdfLine[][] = [];
  let current: PdfLine[] = [];
  let remaining = usable;
  for (const line of lines) {
    const isHeading = line.bold && (line.size ?? 9.5) >= 12;
    const effective = isHeading && current.length > 0 ? { ...line, gapBefore: 8 } : line;
    const height = (effective.gapBefore ?? 0) + (effective.size ?? 9.5) + 4.5;
    if (remaining - height < 0 && current.length > 0) {
      pages.push(current);
      current = [];
      remaining = usable;
    }
    current.push(effective);
    remaining -= height;
  }
  if (current.length > 0) pages.push(current);
  if (pages.length === 0) pages.push([{ text: 'No data' }]);

  const objects: string[] = [];
  const pageObjectIds: number[] = [];
  const contentObjectIds: number[] = [];
  // 1 catalog, 2 pages, 3 font regular, 4 font bold, then page/content pairs.
  for (let index = 0; index < pages.length; index += 1) {
    pageObjectIds.push(5 + index * 2);
    contentObjectIds.push(6 + index * 2);
  }
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
  pages.forEach((linesOnPage, index) => {
    const pageId = pageObjectIds[index]!;
    const contentId = contentObjectIds[index]!;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`;
    const stream = contentStream(linesOnPage, index === 0);
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}
