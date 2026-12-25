import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from './errors.js';
import { t } from './lang.js';

/**
 * Ảnh và file gửi kèm tin nhắn. Mỗi file được lưu trong <dữ liệu>/attachments/<session>/.
 * Ảnh được đưa thẳng cho Claude; các loại khác (PDF, mã nguồn, Excel…) thì Claude nhận đường dẫn và tự đọc
 * bằng công cụ của nó.
 */
export const MAX_FILES = 10;
const MAX_TOTAL = 25 * 1024 * 1024;
const MAX_IMAGE = 3.75 * 1024 * 1024; // 5 MB sau khi mã hoá base64: giới hạn của Claude cho một ảnh

/** Kiểu ảnh đọc từ chính nội dung: sai kiểu thì Claude từ chối cả cuộc trò chuyện, nên không tin lời app khai. */
function imageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (/^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Kiểm tra danh sách app gửi lên; trả [{ name, kind, mediaType, buf }]. */
export function readAttachments(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new HttpError(400, t('attachments phải là một danh sách.', 'attachments must be a list.'));
  if (list.length > MAX_FILES) throw new HttpError(400, t(`Tối đa ${MAX_FILES} file mỗi tin.`, `${MAX_FILES} files per message at most.`));
  let total = 0;
  return list.map((a) => {
    const name = String(a?.name || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f"<>]/g, '').trim().slice(-100) || 'file';
    if (typeof a?.data !== 'string' || !a.data || !/^[A-Za-z0-9+/]+={0,2}$/.test(a.data)) {
      throw new HttpError(400, t(`File rỗng hoặc hỏng: ${name}`, `Empty or damaged file: ${name}`));
    }
    const buf = Buffer.from(a.data, 'base64');
    total += buf.length;
    if (total > MAX_TOTAL) throw new HttpError(413, t('Các file gửi kèm quá lớn (tối đa 25 MB).', 'The attached files are too large (25 MB at most).'));
    const image = imageType(buf);
    if (image && buf.length <= MAX_IMAGE) return { name, kind: 'image', mediaType: image, buf };
    return { name, kind: 'file', mediaType: '', buf };
  });
}

const STORED = /^(img|file)-[0-9a-f]{16}(-[\w.\-]{1,60})?$|^img-[0-9a-f]{16}\.(jpg|png|gif|webp)$/;
export const isStoredName = (file) => typeof file === 'string' && STORED.test(file);

/** Ghi file xuống đĩa (tên theo nội dung, nên gửi lại cùng file không tốn thêm chỗ). */
export function saveAttachment(dir, { name, kind, mediaType, buf }) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
  const file = kind === 'image'
    ? `img-${hash}.${mediaType === 'image/jpeg' ? 'jpg' : mediaType.slice(6)}`
    : `file-${hash}-${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_').slice(-60)}`;
  fs.mkdirSync(dir, { recursive: true });
  const full = path.join(dir, file);
  if (!fs.existsSync(full)) fs.writeFileSync(full, buf, { mode: 0o600 });
  return { kind, name, file, size: buf.length, ...(mediaType ? { mediaType } : {}) };
}

/** Nội dung tin gửi cho Claude: chuỗi khi chỉ có chữ, danh sách khối khi có file kèm. */
export function messageContent(text, attachments) {
  if (!attachments?.length) return text;
  const blocks = [];
  const files = [];
  for (const a of attachments) {
    if (a.kind === 'image') {
      blocks.push({ type: 'image', source: { type: 'base64', media_type: a.mediaType, data: fs.readFileSync(a.path).toString('base64') } });
    } else files.push(`<attached-file name="${a.name}" size="${a.size}" path="${a.path}" />`);
  }
  if (files.length) blocks.push({ type: 'text', text: files.join('\n') });
  if (text.trim()) blocks.push({ type: 'text', text });
  return blocks;
}

/** Ngược lại của phần file ở messageContent; trả [] nếu khối chữ này không phải do nó tạo ra. */
export function parseFileNote(text) {
  const lines = String(text || '').split('\n');
  const out = [];
  for (const line of lines) {
    const m = line.match(/^<attached-file name="([^"]*)" size="(\d+)" path="([^"]+)" \/>$/);
    if (!m) return [];
    out.push({ kind: 'file', name: m[1], size: Number(m[2]), file: m[3].split(/[\\/]/).pop() });
  }
  return out;
}
