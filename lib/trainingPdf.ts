import { randomBytes } from 'crypto';
import { MANUAL, MANUAL_TITLE, MANUAL_SUBTITLE, type Block } from './trainingManual';
import { FAQ, FAQ_GROUPS } from './helpdeskFaq';

export interface PdfRecipient { name: string; email: string; role: string; ref: string; }

const ADMIN_ROLES = ['superuser', 'administrator'];

// Standard PDF fonts only cover Latin-1: swap typographic characters for plain ones.
const plain = (s: string) => s
  .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/\u2192/g, '>')
  .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF]/g, '');

/**
 * Builds a personal copy of the manual. What makes it safe to hand out:
 *  - content is the same vetted user-facing text as the screens (no internal names, no admin notes);
 *  - administrator-only sections are left out unless the recipient is an administrator or superuser;
 *  - every page carries the recipient's name, email, date and a reference in a diagonal mark and a footer;
 *  - the file is locked (print only: no copy, no edit, no form or annotation changes) with a random owner password
 *    that is never stored; there are no links, scripts or attachments, and no author or tool metadata.
 */
export async function buildTrainingPdf(who: PdfRecipient): Promise<Buffer> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    unit: 'mm', format: 'a4', compress: true,
    encryption: { userPermissions: ['print'], ownerPassword: randomBytes(16).toString('hex') },
  });
  doc.setProperties({ title: MANUAL_TITLE });

  const W = 210, H = 297, M = 20, CW = W - 2 * M, BOTTOM = H - 22;
  const GOLD: [number, number, number] = [150, 115, 30], INK: [number, number, number] = [30, 30, 30], MUTED: [number, number, number] = [110, 110, 110];
  let y = M;

  const need = (h: number) => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
  const lines = (text: string, width: number, size: number, style: 'normal' | 'bold' = 'normal') => {
    doc.setFont('helvetica', style); doc.setFontSize(size);
    return doc.splitTextToSize(plain(text), width) as string[];
  };
  const write = (text: string, x: number, width: number, size: number, style: 'normal' | 'bold' = 'normal', color = INK, lh = 1.45) => {
    const ls = lines(text, width, size, style); const step = size * 0.3528 * lh;
    doc.setTextColor(...color); doc.setFont('helvetica', style); doc.setFontSize(size);
    for (const l of ls) { need(step); doc.text(l, x, y + step * 0.75); y += step; }
  };

  // Cover
  doc.setFillColor(17, 17, 17); doc.rect(0, 0, W, 110, 'F');
  doc.setTextColor(201, 168, 76); doc.setFont('helvetica', 'bold'); doc.setFontSize(30); doc.text(MANUAL_TITLE, M, 62);
  doc.setTextColor(220, 220, 220); doc.setFont('helvetica', 'normal'); doc.setFontSize(13); doc.text(MANUAL_SUBTITLE, M, 72);
  doc.setFontSize(10); doc.setTextColor(170, 170, 170); doc.text('PropertyScape.io', M, 82);
  doc.setTextColor(...INK); doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.text('Issued to', M, 130);
  doc.setFont('helvetica', 'normal');
  doc.text(plain(who.name || who.email), M, 138); doc.text(plain(who.email), M, 145);
  doc.text(`Issued ${new Date().toISOString().slice(0, 10)}   -   Reference ${who.ref}`, M, 152);
  doc.setFontSize(9.5); doc.setTextColor(...MUTED);
  doc.text(doc.splitTextToSize('Confidential. This copy is issued to you personally and is marked with your details on every page. Please do not copy, forward or share it. Colleagues can request their own copy from EX Hub.', CW), M, 170);

  const isAdmin = ADMIN_ROLES.includes(who.role);
  doc.addPage(); y = M;

  // Contents
  write('Contents', M, CW, 18, 'bold', GOLD); y += 2;
  const sections = MANUAL.filter(s => !s.admin || isAdmin);
  for (const s of sections) write(s.title, M + 2, CW - 2, 11);
  write('Appendix: Frequently asked questions', M + 2, CW - 2, 11);
  if (!isAdmin) { y += 3; write('Sections for administrators and superusers are not included in this copy.', M, CW, 9, 'normal', MUTED); }

  const block = (b: Block) => {
    if (b.t === 'h') { y += 2; need(12); write(b.text, M, CW, 12, 'bold', GOLD); y += 0.5; }
    else if (b.t === 'p') { write(b.text, M, CW, 10); y += 1.5; }
    else if (b.t === 'ul' || b.t === 'ol') {
      b.items.forEach((it, i) => {
        const ls = lines(it, CW - 8, 10); const step = 10 * 0.3528 * 1.45;
        need(step * Math.min(ls.length, 2));
        doc.setTextColor(...INK); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        doc.text(b.t === 'ul' ? '-' : `${i + 1}.`, M + 1, y + step * 0.75);
        for (const l of ls) { need(step); doc.text(l, M + 7, y + step * 0.75); y += step; }
        y += 0.8;
      });
      y += 1;
    } else {
      const n = b.head.length, cw = CW / n, pad = 1.8, step = 9 * 0.3528 * 1.4;
      const drawRow = (cells: string[], head: boolean) => {
        const cl = cells.map(c => lines(c, cw - 2 * pad, 9, head ? 'bold' : 'normal'));
        const h = Math.max(...cl.map(l => l.length)) * step + 2 * pad;
        need(h);
        if (head) { doc.setFillColor(236, 228, 205); doc.rect(M, y, CW, h, 'F'); }
        doc.setDrawColor(200, 200, 200); doc.rect(M, y, CW, h);
        cl.forEach((ls, i) => {
          if (i) doc.line(M + i * cw, y, M + i * cw, y + h);
          doc.setFont('helvetica', head ? 'bold' : 'normal'); doc.setFontSize(9); doc.setTextColor(...INK);
          ls.forEach((l, k) => doc.text(l, M + i * cw + pad, y + pad + step * (k + 0.75)));
        });
        y += h;
      };
      drawRow(b.head, true); b.rows.forEach(r => drawRow(r, false)); y += 3;
    }
  };

  for (const s of sections) {
    doc.addPage(); y = M;
    write(s.title, M, CW, 16, 'bold', GOLD); y += 2;
    s.blocks.forEach(block);
  }

  // FAQ appendix: user-facing answers only (never the admin notes)
  doc.addPage(); y = M;
  write('Appendix: Frequently asked questions', M, CW, 16, 'bold', GOLD); y += 2;
  for (const g of FAQ_GROUPS) {
    const items = FAQ.filter(e => e.group === g);
    if (!items.length) continue;
    need(20); y += 2; write(g, M, CW, 12, 'bold', GOLD); y += 0.5;
    for (const e of items) {
      need(16); write(e.q, M, CW, 10, 'bold');
      for (const para of e.a) write(para, M + 3, CW - 3, 9.5);
      y += 2;
    }
  }

  // Every page: personal mark + footer
  const total = doc.getNumberOfPages();
  const stamp = `${who.name || who.email} - ${who.email} - ${new Date().toISOString().slice(0, 10)} - ${who.ref}`;
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.09 }));
    doc.setTextColor(60, 60, 60); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text(plain(stamp), W / 2, H / 2, { align: 'center', angle: 40 });
    doc.text(plain(stamp), W / 2 - 25, H / 2 - 70, { align: 'center', angle: 40 });
    doc.text(plain(stamp), W / 2 + 25, H / 2 + 70, { align: 'center', angle: 40 });
    doc.restoreGraphicsState();
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(plain(`${MANUAL_TITLE} - issued to ${who.name || who.email} - Ref ${who.ref} - Confidential, do not copy or forward`), M, H - 10);
    doc.text(`${p} / ${total}`, W - M, H - 10, { align: 'right' });
  }

  return Buffer.from(doc.output('arraybuffer'));
}
