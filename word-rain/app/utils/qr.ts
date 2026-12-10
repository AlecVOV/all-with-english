/**
 * QR code for a share link, drawn as one SVG path (crisp at any size, colors
 * from CSS). qrcode-generator (MIT, no dependencies) is imported on demand,
 * so it is only downloaded when someone opens the share dialog.
 */
export interface QrCode {
  /** modules per side, without the quiet zone */
  size: number;
  /** SVG path in module units: one 1×1 square per dark module */
  path: string;
}

export async function makeQr(text: string): Promise<QrCode> {
  const { default: qrcode } = await import('qrcode-generator');
  const qr = qrcode(0, 'M'); // smallest version that fits; M = ~15% damage tolerance
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  let path = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) if (qr.isDark(r, c)) path += `M${c} ${r}h1v1h-1z`;
  }
  return { size, path };
}

/** Link students open to play a lesson directly. */
export function playLink(origin: string, wordSetId: string): string {
  return `${origin.replace(/\/+$/, '')}/play/${encodeURIComponent(wordSetId)}`;
}
