// Gửi kèm file, sửa tin / tạo lại câu trả lời, đổi phiên bản, ghim, chat gần đây và tìm kiếm.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { Manager } from '../src/manager.js';
import { createServer } from '../src/http.js';
import { messageContent, parseFileNote, readAttachments } from '../src/attachments.js';
import { transcriptToEvents } from '../src/history.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const b64 = (s) => Buffer.from(s).toString('base64');
const TOKEN = 'testtoken123';
let tmp, work, manager, server, base, calls, transcripts;

// Lịch sử giả: mỗi session Claude là một danh sách message, như transcript thật.
const history = {
  list: async () => [...transcripts].map(([id, m]) => ({ claudeSessionId: id, title: `phiên ${id}`, updatedAt: m.length, cwd: work, gitBranch: null })),
  info: async (id) => (transcripts.has(id) ? { claudeSessionId: id, title: id, updatedAt: Date.now(), cwd: work } : null),
  events: async (id) => transcriptToEvents(transcripts.get(id) || []),
  forkBefore: async (id, dir, uuid) => {
    const list = transcripts.get(id);
    const at = list.findIndex((m) => m.uuid === uuid);
    if (at < 0) return undefined;
    if (at === 0) return null;
    const fork = `fork-${transcripts.size}`;
    transcripts.set(fork, list.slice(0, at));
    return fork;
  },
};

async function runner(req) {
  calls.push(req);
  const id = req.resume || `new-${transcripts.size}`;
  if (!transcripts.has(id)) transcripts.set(id, []);
  req.onEvent({ type: 'init', claudeSessionId: id });
  if (req.text === 'treo') await new Promise((_, reject) => req.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const n = calls.length;
  transcripts.get(id).push(
    { type: 'user', uuid: req.uuid, message: { content: messageContent(req.text, req.attachments) } },
    { type: 'assistant', uuid: `a${n}`, message: { content: [{ type: 'text', text: `trả lời ${n}: ${req.text}` }] } },
  );
  req.onEvent({ type: 'assistant', text: `trả lời ${n}: ${req.text}` });
  req.onEvent({ type: 'result', ok: true, text: '' });
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-chat-'));
  work = path.join(tmp, 'work');
  fs.mkdirSync(work);
  calls = []; transcripts = new Map();
  manager = new Manager({ store: new Store(path.join(tmp, 'data')), runner, history });
  server = createServer({ manager, token: TOKEN, webDir: tmp });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(method, p, body) {
  const res = await fetch(base + p, { method, headers: { Authorization: `Bearer ${TOKEN}` }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
async function idle(id) {
  for (let i = 0; i < 200; i++) { if (manager.get(id).status === 'idle') return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('session không về idle');
}
async function say(id, text, files) { manager.send(id, text, files); await idle(id); }
const users = async (id) => (await manager.poll(id, { waitMs: 0 })).events.filter((e) => e.type === 'user');

test('gửi kèm ảnh và file: runner nhận file trên đĩa, app tải lại được ảnh', async () => {
  const { id } = manager.create({ cwd: work });
  const sent = await call('POST', `/sessions/${id}/messages`, { text: '', attachments: [{ name: 'a.png', data: PNG }, { name: 'Báo cáo.csv', data: b64('a,b') }] });
  assert.equal(sent.status, 202);
  await idle(id);
  const req = calls.at(-1);
  assert.deepEqual(req.attachments.map((a) => a.kind), ['image', 'file']);
  assert.equal(fs.readFileSync(req.attachments[1].path, 'utf8'), 'a,b');
  assert.equal(path.dirname(req.attachments[1].path), req.attachmentsDir, 'Claude được phép đọc đúng thư mục chứa file');
  const [event] = await users(id);
  assert.deepEqual(event.attachments.map((a) => a.name), ['a.png', 'Báo cáo.csv']);

  const get = (file) => fetch(`${base}/sessions/${id}/attachments/${file}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const image = await get(event.attachments[0].file);
  assert.equal(image.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await image.arrayBuffer()).toString('base64'), PNG);
  assert.equal((await get(event.attachments[1].file)).headers.get('content-type'), 'application/octet-stream');
  for (const bad of ['..%2F..%2Fsessions.json', '%2Fetc%2Fpasswd', 'img-0000000000000000.png']) assert.equal((await get(bad)).status, 404);
  assert.equal((await fetch(`${base}/sessions/${id}/attachments/${event.attachments[0].file}`)).status, 401);

  const dir = req.attachmentsDir;
  manager.remove(id);
  assert.equal(fs.existsSync(dir), false, 'gỡ session thì xoá bản sao file');
});

test('file gửi kèm sai thì từ chối, không tạo lượt chat', async () => {
  const { id } = manager.create({ cwd: work });
  const n = calls.length;
  for (const attachments of ['x', [{ name: 'a', data: '' }], [{ name: 'a', data: 'không phải base64' }], Array(11).fill({ name: 'a', data: PNG })]) {
    assert.equal((await call('POST', `/sessions/${id}/messages`, { text: 'x', attachments })).status, 400);
  }
  assert.equal(calls.length, n);
  assert.equal(readAttachments([{ name: 'gia.png', mediaType: 'image/png', data: b64('đây là chữ, không phải ảnh') }])[0].kind, 'file');
  assert.equal(readAttachments([{ name: '../../x"<y>.txt', data: b64('a') }])[0].name, 'xy.txt');
});

test('ghi chú file trong transcript đọc ngược lại được, không lẫn với chữ người dùng gõ', () => {
  const content = messageContent('xem đi', [{ kind: 'file', name: 'a b.csv', size: 3, path: 'C:\\d\\file-0123456789abcdef-a_b.csv' }]);
  assert.deepEqual(parseFileNote(content[0].text), [{ kind: 'file', name: 'a b.csv', size: 3, file: 'file-0123456789abcdef-a_b.csv' }]);
  assert.deepEqual(parseFileNote('chữ <attached-file name="a" size="1" path="b" />'), []);
  const events = transcriptToEvents([{ type: 'user', uuid: 'u', message: { content } }]);
  assert.equal(events.length, 1);
  assert.equal(events[0].text, 'xem đi');
  assert.equal(events[0].attachments.length, 1);
});

test('sửa tin giữa cuộc trò chuyện: chạy lại từ đó, bản cũ còn nguyên và chuyển qua lại được', async () => {
  const { id } = manager.create({ cwd: work });
  await say(id, 'một');
  await say(id, 'hai', [{ name: 'a.png', data: PNG }]);
  await say(id, 'ba');
  const first = manager.get(id).claudeSessionId;
  const listed = (await manager.workspaceSessions(work)).sessions.length;
  const epoch = (await manager.poll(id, { waitMs: 0 })).epoch;
  const two = (await users(id))[1];

  assert.equal((await call('POST', `/sessions/${id}/rewind`, { seq: two.seq, uuid: 'khác' })).status, 404);
  assert.equal((await call('POST', `/sessions/${id}/rewind`, { seq: two.seq, uuid: two.uuid, text: 'hai sửa' })).status, 202);
  await idle(id);
  assert.deepEqual((await users(id)).map((e) => e.text), ['một', 'hai sửa']);
  assert.equal(calls.at(-1).attachments.length, 1, 'ảnh của tin cũ được giữ');
  assert.equal((await manager.poll(id, { epoch, waitMs: 0 })).reset, true, 'app đang mở được báo nạp lại');
  const second = manager.get(id).claudeSessionId;
  assert.notEqual(second, first);
  assert.deepEqual(manager.get(id).versions, [first, second]);
  assert.equal((await manager.workspaceSessions(work)).sessions.length, listed, 'nhánh cũ không hiện thành session riêng');

  await manager.switchVersion(id, 0);
  assert.deepEqual((await users(id)).map((e) => e.text), ['một', 'hai', 'ba']);
  assert.equal((await call('POST', `/sessions/${id}/version`, { index: 9 })).status, 404);
});

test('tạo lại câu trả lời cho tin đầu tiên: mở phiên mới, bản cũ thành phiên bản 1', async () => {
  const { id } = manager.create({ cwd: work });
  await say(id, 'chào');
  const old = manager.get(id).claudeSessionId;
  await manager.rewind(id, { seq: 1 });
  await idle(id);
  assert.equal(calls.at(-1).resume, null);
  assert.equal(calls.at(-1).text, 'chào');
  assert.equal(manager.get(id).versions.length, 2);
  assert.equal(manager.get(id).versions[0], old);
});

test('tin lưu từ bản cũ (chưa có uuid) vẫn sửa được; tin không có trong transcript thì báo lỗi và giữ nguyên', async () => {
  const { id } = manager.create({ cwd: work });
  await say(id, 'lặp'); await say(id, 'lặp'); await say(id, 'cuối');
  const events = manager.live.get(id).events;
  for (const e of events) delete e.uuid;
  const again = events.filter((e) => e.text === 'lặp')[1];
  await manager.rewind(id, { seq: again.seq, text: 'mới' });
  await idle(id);
  assert.deepEqual((await users(id)).map((e) => e.text), ['lặp', 'mới']);

  const last = (await users(id))[1];
  last.uuid = 'không-có';
  await assert.rejects(manager.rewind(id, { seq: last.seq, text: 'x' }), { status: 409 });
  assert.equal((await users(id)).length, 2);
});

test('đang bận thì không sửa tin hay đổi phiên bản', async () => {
  const { id } = manager.create({ cwd: work });
  manager.send(id, 'treo');
  assert.equal((await call('POST', `/sessions/${id}/rewind`, { seq: 1 })).status, 409);
  assert.equal((await call('POST', `/sessions/${id}/version`, { index: 0 })).status, 409);
  manager.interrupt(id);
  await idle(id);
});

test('ghim, mức suy nghĩ và tìm kiếm không dấu', async () => {
  const { id } = manager.create({ cwd: work, title: 'Việc cũ' });
  await say(id, 'Kiểm tra đơn hàng tồn');
  const other = manager.create({ cwd: work, title: 'Việc mới' });
  await say(other.id, 'x');
  assert.equal((await call('PATCH', `/sessions/${id}`, { pinned: true, effort: 'high' })).status, 200);
  assert.equal((await call('PATCH', `/sessions/${id}`, { effort: 'siêu cao' })).status, 400);
  await say(id, 'y');
  assert.equal(calls.at(-1).effort, 'high');
  await say(other.id, 'z');
  assert.equal((await call('GET', '/recent')).body.sessions[0].id, id, 'ghim đứng đầu dù không mới nhất');
  const found = (await call('GET', '/recent?q=don%20hang')).body.sessions;
  assert.deepEqual(found.map((s) => s.id), [id]);
  assert.match(found[0].snippet, /đơn hàng/);
  assert.deepEqual((await call('GET', '/recent?q=khongcogi')).body.sessions, []);
});
