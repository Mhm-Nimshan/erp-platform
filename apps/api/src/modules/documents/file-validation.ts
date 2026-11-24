/**
 * Upload validation. The client's Content-Type and file name are untrusted: the extension must be allow-listed AND
 * the leading bytes must match what that extension claims. The stored MIME type comes from OUR table, never the client.
 * Active content (html, svg, js, exe, ...) is not allowed at all.
 */
type Kind = 'pdf' | 'png' | 'jpeg' | 'gif' | 'webp' | 'zip' | 'text';

const EXTENSIONS: Record<string, { kind: Kind; mime: string }> = {
  pdf: { kind: 'pdf', mime: 'application/pdf' },
  png: { kind: 'png', mime: 'image/png' },
  jpg: { kind: 'jpeg', mime: 'image/jpeg' },
  jpeg: { kind: 'jpeg', mime: 'image/jpeg' },
  gif: { kind: 'gif', mime: 'image/gif' },
  webp: { kind: 'webp', mime: 'image/webp' },
  docx: { kind: 'zip', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { kind: 'zip', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  pptx: { kind: 'zip', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  txt: { kind: 'text', mime: 'text/plain; charset=utf-8' },
  csv: { kind: 'text', mime: 'text/csv; charset=utf-8' },
};

export const ALLOWED_EXTENSIONS = Object.keys(EXTENSIONS);

function sniff(buf: Buffer): Kind | null {
  const starts = (...bytes: number[]) => bytes.every((b, i) => buf[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return 'pdf'; // %PDF-
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (starts(0xff, 0xd8, 0xff)) return 'jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'gif'; // GIF8
  if (starts(0x52, 0x49, 0x46, 0x46) && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'zip'; // PK\x03\x04 (Office Open XML)
  // text: no NUL bytes in the first 8 KiB and valid UTF-8
  const head = buf.subarray(0, 8192);
  if (head.includes(0)) return null;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(head);
  } catch {
    return null;
  }
  return 'text';
}

export interface ValidatedFile {
  filename: string;
  mime: string;
}

export function sanitizeFilename(original: string): string {
  const base = original.replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').replace(/^\.+/, '').trim();
  return cleaned.slice(0, 120);
}

/** Returns the safe name and server-chosen MIME type, or a human readable reason the file is refused. */
export function validateUpload(originalName: string, data: Buffer): ValidatedFile | { error: string } {
  const filename = sanitizeFilename(originalName);
  const ext = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
  const rule = EXTENSIONS[ext];
  if (!filename || !rule) return { error: `File type ".${ext}" is not allowed. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}` };
  if (data.length === 0) return { error: 'The file is empty' };
  const detected = sniff(data);
  if (detected !== rule.kind) return { error: 'The file content does not match its extension' };
  return { filename, mime: rule.mime };
}
