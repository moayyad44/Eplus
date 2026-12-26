/** Phones and tablets (touch screens): where the share button is shown. */
export const isTouchDevice = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * Turns a printed page into a PDF (as it looks on screen, Arabic included) and opens the device's share sheet
 * (WhatsApp, email, Drive…). Where the browser cannot share files (e.g. the system opened over plain http by IP),
 * the PDF is downloaded instead; returns which of the two happened.
 */
export async function sharePdf(el: HTMLElement, title: string, opts: { thermal?: boolean } = {}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const [{ toJpeg }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  const w = el.offsetWidth, h = el.offsetHeight;
  const img = await toJpeg(el, { quality: 0.92, pixelRatio: 2, backgroundColor: '#ffffff', style: { boxShadow: 'none', margin: '0' } });
  let pdf: InstanceType<typeof jsPDF>;
  if (opts.thermal) {
    // Receipt printer paper: one long page, 80 mm wide.
    const pw = 80, ph = (pw * h) / w;
    pdf = new jsPDF({ unit: 'mm', format: [pw, ph], orientation: 'portrait' });
    pdf.addImage(img, 'JPEG', 0, 0, pw, ph);
  } else {
    // A4, the picture continues on the next page when it is longer than one.
    pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const pw = 210, pageH = 297, ih = (pw * h) / w;
    for (let y = 0; y < ih - 0.5; y += pageH) {
      if (y > 0) pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, -y, pw, ih);
    }
  }
  const name = `${title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'document'}.pdf`;
  const file = new File([pdf.output('blob')], name, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  pdf.save(name);
  return 'downloaded';
}
