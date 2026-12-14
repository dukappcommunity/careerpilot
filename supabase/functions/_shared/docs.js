// Upload safety checks and text extraction.
// Scanning: structural checks run always (file type by magic bytes, PDF active content, DOCX macros/OLE objects).
// If CLAMAV_URL points to a self-hosted ClamAV REST service, files are also scanned there. User documents are never
// sent to third-party scanning services such as VirusTotal (privacy).
import { unzipSync, strFromU8 } from 'fflate';

const MAGIC = {
  pdf: [0x25, 0x50, 0x44, 0x46], // %PDF
  zip: [0x50, 0x4b, 0x03, 0x04], // DOCX
  png: [0x89, 0x50, 0x4e, 0x47],
  jpg: [0xff, 0xd8, 0xff],
  webp: [0x52, 0x49, 0x46, 0x46],
};
const starts = (bytes, sig) => sig.every((b, i) => bytes[i] === b);

export function sniffType(bytes) {
  if (starts(bytes, MAGIC.pdf)) return 'application/pdf';
  if (starts(bytes, MAGIC.zip)) return 'application/zip';
  if (starts(bytes, MAGIC.png)) return 'image/png';
  if (starts(bytes, MAGIC.jpg)) return 'image/jpeg';
  if (starts(bytes, MAGIC.webp)) return 'image/webp';
  return 'unknown';
}

/** @returns {{ status: 'clean'|'infected'|'error', reasons: string[] }} */
export async function scanFile(bytes, declaredMime, fileName) {
  const reasons = [];
  const sniffed = sniffType(bytes);
  const isDocx = declaredMime.includes('wordprocessingml');
  if (declaredMime === 'application/pdf' && sniffed !== 'application/pdf') reasons.push('Not a real PDF');
  if (isDocx && sniffed !== 'application/zip') reasons.push('Not a real DOCX');
  if (declaredMime.startsWith('image/') && sniffed !== declaredMime) reasons.push('Image type mismatch');
  if (/\.(exe|js|vbs|bat|cmd|scr|jar|docm|xlsm|html?)$/i.test(fileName)) reasons.push('Blocked file extension');

  if (sniffed === 'application/pdf') {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 8 * 1024 * 1024)));
    if (/\/(JavaScript|JS)\b/.test(head)) reasons.push('PDF contains JavaScript');
    if (/\/Launch\b/.test(head)) reasons.push('PDF contains a launch action');
    if (/\/EmbeddedFile\b/.test(head)) reasons.push('PDF contains embedded files');
  }
  if (isDocx && sniffed === 'application/zip') {
    try {
      const files = unzipSync(bytes, { filter: (f) => f.name.endsWith('.rels') || /vbaProject\.bin$|activeX|embeddings\//.test(f.name) });
      const names = Object.keys(files);
      if (names.some((n) => /vbaProject\.bin$/.test(n))) reasons.push('Document contains macros');
      if (names.some((n) => /activeX|embeddings\//.test(n))) reasons.push('Document contains embedded objects');
      for (const n of names.filter((x) => x.endsWith('.rels'))) {
        const xml = strFromU8(files[n]);
        if (/TargetMode="External"[^>]*Type="[^"]*(oleObject|attachedTemplate|frame)/i.test(xml) || /Type="[^"]*(oleObject|attachedTemplate)"[^>]*TargetMode="External"/i.test(xml))
          reasons.push('Document loads external content');
      }
    } catch {
      reasons.push('Corrupt DOCX');
    }
  }

  const clam = Deno.env.get('CLAMAV_URL');
  if (clam && !reasons.length) {
    try {
      const form = new FormData();
      form.append('file', new Blob([bytes]), 'upload');
      const res = await fetch(clam, { method: 'POST', body: form, headers: Deno.env.get('CLAMAV_TOKEN') ? { Authorization: `Bearer ${Deno.env.get('CLAMAV_TOKEN')}` } : {} });
      if (!res.ok) return { status: 'error', reasons: [`Scanner error ${res.status}`] };
      const out = await res.json();
      if (out.infected || out.Status === 'FOUND' || out.result === 'infected') reasons.push(`Malware: ${out.viruses ?? out.Description ?? 'detected'}`);
    } catch (e) {
      return { status: 'error', reasons: [`Scanner unavailable: ${e.message}`] };
    }
  }
  return { status: reasons.length ? 'infected' : 'clean', reasons };
}

/** Plain text of a DOCX (paragraphs and table cells). */
export function docxText(bytes) {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = strFromU8(files['word/document.xml'] ?? new Uint8Array());
  return xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
