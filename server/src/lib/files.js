import multer from 'multer';
import { one } from '../db.js';
import { fail } from './core.js';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } }).single('file');

// trust the file's first bytes, not its name or the browser's claim
function sniff(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

export async function saveFile(client, did, file, { pdf = false } = {}) {
  if (!file) fail(400, 'Choose a file to upload');
  const mime = sniff(file.buffer);
  if (!mime || (mime === 'application/pdf' && !pdf)) fail(400, pdf ? 'Only JPG, PNG, WEBP or PDF files are allowed' : 'Only JPG, PNG or WEBP images are allowed');
  const name = file.originalname.replace(/[^\w.\- ]/g, '_').slice(-80);
  return (await one('INSERT INTO files (dealership_id,mime,name,data) VALUES ($1,$2,$3,$4) RETURNING id', [did, mime, name, file.buffer], client)).id;
}

export async function sendFile(res, did, fileId) {
  const f = await one('SELECT mime,name,data FROM files WHERE dealership_id=$1 AND id=$2', [did, fileId]);
  if (!f) fail(404, 'File not found');
  res.set({ 'Content-Type': f.mime, 'Content-Disposition': `inline; filename="${f.name}"`, 'Cache-Control': 'private, max-age=300', 'Cross-Origin-Resource-Policy': 'same-site' });
  res.send(f.data);
}
