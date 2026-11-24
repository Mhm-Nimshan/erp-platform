import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sanitizeFilename, validateUpload } from './file-validation';
import { assertSafeKey, LocalObjectStorage, S3ObjectStorage } from './object-storage';

const PDF = Buffer.from('%PDF-1.4\n%fake\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(16)]);
const EXE = Buffer.from('MZ\x90\x00\x03');
const ok = (name: string, data: Buffer) => validateUpload(name, data);

describe('upload validation', () => {
  it('accepts allow-listed types whose content matches, and chooses the MIME type itself', () => {
    expect(ok('a.pdf', PDF)).toEqual({ filename: 'a.pdf', mime: 'application/pdf' });
    expect(ok('p.PNG', PNG)).toMatchObject({ mime: 'image/png' });
    expect(ok('p.jpg', JPEG)).toMatchObject({ mime: 'image/jpeg' });
    expect(ok('r.docx', ZIP)).toMatchObject({ mime: expect.stringContaining('wordprocessingml') });
    expect(ok('t.csv', Buffer.from('a,b\n1,2\n'))).toMatchObject({ mime: 'text/csv; charset=utf-8' });
    expect(ok('t.txt', Buffer.from('héllo wörld'))).toMatchObject({ mime: 'text/plain; charset=utf-8' });
  });

  it('refuses content that does not match the extension', () => {
    for (const [name, data] of [['x.pdf', EXE], ['x.png', PDF], ['x.txt', PNG], ['x.docx', PDF], ['x.jpg', Buffer.from('plain text')], ['x.txt', Buffer.from([0x61, 0x00, 0x62])]] as const) {
      expect(ok(name, data)).toEqual({ error: expect.stringMatching(/does not match/) });
    }
  });

  it('refuses disallowed, missing and tricky extensions', () => {
    for (const name of ['run.exe', 'page.html', 'pic.svg', 'x.js', 'x.php', 'noext', '.pdf', 'evil.pdf.exe', '']) {
      expect(ok(name, PDF)).toHaveProperty('error');
    }
    expect(ok('empty.txt', Buffer.alloc(0))).toEqual({ error: 'The file is empty' });
  });

  it('sanitises file names', () => {
    expect(sanitizeFilename('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(sanitizeFilename('C:\\Users\\me\\report.pdf')).toBe('report.pdf');
    expect(sanitizeFilename('a"b<c>:d|e?f*.pdf')).toBe('abcdef.pdf');
    expect(sanitizeFilename('line\r\nbreak.pdf')).toBe('linebreak.pdf');
    expect(sanitizeFilename('...hidden.pdf')).toBe('hidden.pdf');
    expect(sanitizeFilename('x'.repeat(300) + '.pdf').length).toBe(120);
  });
});

describe('storage keys and local driver', () => {
  it('rejects unsafe keys', () => {
    for (const k of ['../x', 'a/../b', '/abs', 'a//b', 'a/', '', 'a b', 'a\\b', 'x\0y']) expect(() => assertSafeKey(k)).toThrow();
    expect(() => assertSafeKey('0198-company/2026/3f2a-uuid')).not.toThrow();
  });

  it('stores inside its root, round-trips bytes, never overwrites, and deletes idempotently', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'erp-storage-unit-'));
    try {
      const s = new LocalObjectStorage(root);
      await s.put('c1/2026/abc', Buffer.from('hello'));
      expect((await s.get('c1/2026/abc')).toString()).toBe('hello');
      await expect(s.put('c1/2026/abc', Buffer.from('overwrite'))).rejects.toThrow();
      expect((await s.get('c1/2026/abc')).toString()).toBe('hello');
      await expect(s.get('../outside')).rejects.toThrow(/Unsafe/);
      await expect(s.put('../../escape', Buffer.from('x'))).rejects.toThrow(/Unsafe/);
      await s.delete('c1/2026/abc');
      await s.delete('c1/2026/abc'); // second delete is fine
      expect(await readdir(path.join(root, 'c1', '2026'))).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('S3 driver (against a fake client)', () => {
  it('sends the expected commands and validates keys before talking to S3', async () => {
    const sent: { name: string; input: Record<string, unknown> }[] = [];
    const client = {
      send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
        sent.push({ name: cmd.constructor.name, input: cmd.input });
        return cmd.constructor.name === 'GetObjectCommand' ? { Body: { transformToByteArray: async () => new Uint8Array([104, 105]) } } : {};
      },
    };
    const s3 = new S3ObjectStorage(client as never, 'erp-docs');
    await s3.put('c/2026/k', Buffer.from('hi'), 'application/pdf');
    expect((await s3.get('c/2026/k')).toString()).toBe('hi');
    await s3.delete('c/2026/k');
    expect(sent.map((c) => c.name)).toEqual(['PutObjectCommand', 'GetObjectCommand', 'DeleteObjectCommand']);
    expect(sent[0]!.input).toMatchObject({ Bucket: 'erp-docs', Key: 'c/2026/k', ContentType: 'application/pdf' });
    await expect(s3.get('../etc/passwd')).rejects.toThrow(/Unsafe/);
    expect(sent).toHaveLength(3); // nothing was sent for the bad key
  });
});
