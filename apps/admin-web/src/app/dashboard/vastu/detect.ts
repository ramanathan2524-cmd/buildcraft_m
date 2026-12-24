import type { VastuRoom } from '@/lib/api';

/** Most specific first: "bath room" before "room", "overhead tank" before "tank". */
const WORDS: [RegExp, string][] = [
  [/\b(o\.?h\.?t|over ?head)\b/, 'overhead_tank'], [/\bseptic\b/, 'septic'], [/\bsump\b/, 'sump'],
  [/\b(toilet|bath|wc|w\.c|powder)\b|bathroom|washroom|\btoi\b/, 'toilet'], [/\b(pooja|puja|prayer|mandir)\b/, 'prayer'],
  [/\b(master|m)\W*bed/, 'main_bedroom'], [/\bbed(room)?\b|\bguest\b/, 'bedroom'], [/kitchen/, 'kitchen'], [/\bdining\b/, 'dining'],
  [/\b(living|hall|drawing room|family)\b/, 'living'], [/\b(stair|stairs|staircase)\b/, 'stairs'], [/\b(study|office|library)\b/, 'study'],
  [/\bstore\b/, 'store'], [/\b(car|parking|garage|porch|portico)\b/, 'parking'], [/\b(entrance|entry|foyer|main door)\b/, 'entrance'], [/\b(courtyard|o\.?t\.?s|open to sky)\b/, 'open'],
];
export const roomKind = (text: string): string | null => WORDS.find(([r]) => r.test(text.toLowerCase()))?.[1] ?? null;

interface Piece { text: string; x: number; y: number; w: number; h: number }
/** Joins words that sit next to each other on a line, then keeps the ones that name a room. */
export function roomsFrom(pieces: Piece[], width: number, height: number): VastuRoom[] {
  const lines: Piece[] = [];
  for (const p of [...pieces].filter((q) => q.text.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const near = lines.find((l) => Math.abs(l.y - p.y) < p.h * 0.5 && p.x - (l.x + l.w) < p.h * 1.2 && p.x >= l.x);
    if (near) { near.text += ` ${p.text}`; near.w = p.x + p.w - near.x; } else lines.push({ ...p });
  }
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return lines.flatMap((l) => {
    const kind = l.text.length <= 60 ? roomKind(l.text) : null;
    return kind ? [{ kind, x: clamp((l.x + l.w / 2) / width), y: clamp((l.y - l.h / 2) / height), label: l.text.trim().slice(0, 80) }] : [];
  }).slice(0, 80);
}

/** Opens a picture or the first page of a PDF, all inside the browser. PDFs with real text also give their room names. */
export async function openDrawing(file: File): Promise<{ url: string; rooms: VastuRoom[]; readable: boolean }> {
  if (file.type.startsWith('image/') && file.type !== 'image/svg+xml') return { url: URL.createObjectURL(file), rooms: [], readable: false };
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) throw new Error('Choose a PDF or a picture. From AutoCAD or SketchUp, export a PDF first.');
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const page = await (await task.promise).getPage(1);
    const base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: Math.min(4, 1800 / Math.max(base.width, base.height)) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(view.width);
    canvas.height = Math.ceil(view.height);
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
    const text = await page.getTextContent();
    const pieces = text.items.flatMap((t) => {
      if (!('str' in t)) return [];
      const m = pdfjs.Util.transform(view.transform, t.transform);
      return [{ text: t.str, x: m[4], y: m[5], w: t.width * view.scale, h: Math.hypot(m[2], m[3]) || 10 }];
    });
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('This page is too large to show.');
    return { url: URL.createObjectURL(blob), rooms: roomsFrom(pieces, view.width, view.height), readable: pieces.length > 0 };
  } finally { await task.destroy(); }
}
