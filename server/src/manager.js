import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { normPath } from './history.js';
import { readAttachments, saveAttachment, isStoredName } from './attachments.js';
import { t } from './lang.js';
import { HttpError } from './errors.js';

// 'auto': một bộ phân loại duyệt hoặc từ chối từng thao tác, chỉ hỏi người dùng khi nó không tự quyết được.
// Không có 'bypassPermissions': điều khiển từ xa mà bỏ hẳn kiểm tra quyền thì quá rủi ro.
export const MODES = ['default', 'acceptEdits', 'plan', 'auto'];

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export { HttpError };

/**
 * Quản lý trạng thái các session: lượt chat đang chạy, yêu cầu quyền đang chờ,
 * và các client đang long-poll.
 *
 * `runner` là hàm chạy một lượt:
 *   runner({ text, attachments, uuid, cwd, resume, mode, model, effort, signal, onEvent, askPermission, onInject }) -> Promise<void>
 */
export class Manager {
  constructor({ store, runner, history, notify }) {
    this.store = store;
    this.runner = runner;
    // Gọi khi một lượt kết thúc hoặc Claude xin quyền mà không có app nào đang mở session đó
    // (kind: 'done' | 'ask' | 'error'). serve.js nối cái này vào thông báo đẩy.
    this.notify = notify || (() => {});
    // Trong lúc có app đang mở một session rảnh, cứ ngần này mili giây lại xem session đó có được
    // chat tiếp ở nơi khác (VS Code, terminal) không, để app thấy ngay mà không phải ra vào lại.
    this.watchMs = 2000;
    // Nguồn đọc session Claude Code có sẵn trên máy; không có thì chỉ thấy session của hệ thống này.
    this.history = history || { list: async () => [], info: async () => null, events: async () => [] };
    this.sessions = new Map(); // id -> meta (lưu đĩa)
    this.limits = {}; // giới hạn sử dụng của tài khoản, cập nhật sau mỗi lượt chat
    this.live = new Map(); // id -> trạng thái trong bộ nhớ
    for (const meta of store.loadSessions()) {
      this.sessions.set(meta.id, meta);
      // Server tắt giữa lượt: lượt đó đã mất, báo rõ thay vì treo ở "running".
      if (meta.status !== 'idle') {
        meta.status = 'idle';
        const live = this.#live(meta.id);
        this.#append(meta.id, live, {
          type: 'error',
          text: 'Server đã khởi động lại giữa lượt chat; lượt đó bị huỷ. Hãy gửi lại tin nhắn.',
        });
      }
    }
    this.#save();
  }

  // ---------- truy vấn ----------

  list() {
    return [...this.sessions.values()]
      .map((m) => this.#view(m))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  get(id) {
    return this.#view(this.#meta(id));
  }

  // ---------- thay đổi ----------

  /**
   * Tạo session mới, hoặc mở một session Claude Code có sẵn (claudeSessionId)
   * để chat tiếp: lịch sử được nạp từ transcript của Claude.
   */
  async open({ cwd, title, mode, model, claudeSessionId }) {
    if (!claudeSessionId) return this.create({ cwd, title, mode, model });
    if (typeof claudeSessionId !== 'string' || !/^[0-9a-f-]{8,64}$/i.test(claudeSessionId)) {
      throw new HttpError(400, t('claudeSessionId không hợp lệ.', 'Invalid claudeSessionId.'));
    }
    for (const m of this.sessions.values()) {
      if (m.claudeSessionId === claudeSessionId) return this.#view(m);
    }
    const info = await this.history.info(claudeSessionId, cwd);
    if (!info) throw new HttpError(404, t('Không tìm thấy session Claude này trong thư mục đã chọn.', 'This Claude session was not found in the chosen folder.'));
    // Bấm đúp: yêu cầu thứ hai có thể đã tạo xong trong lúc mình chờ đọc lịch sử.
    for (const m of this.sessions.values()) {
      if (m.claudeSessionId === claudeSessionId) return this.#view(m);
    }
    const created = this.create({ cwd, title: title || info.title, mode, model });
    const meta = this.sessions.get(created.id);
    meta.claudeSessionId = claudeSessionId;
    await this.#resync(meta, true);
    meta.updatedAt = info.updatedAt || meta.updatedAt;
    this.#save();
    return this.#view(meta);
  }

  /** Các thư mục con của `root` (và chính nó) kèm số session trong từng workspace. */
  async workspaces(root) {
    if (typeof root !== 'string' || !root.trim()) throw new HttpError(400, t('Thiếu thư mục gốc (root).', 'Missing root folder (root).'));
    root = path.resolve(root.trim());
    let entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      throw new HttpError(400, t(`Không đọc được thư mục: ${root}`, `Could not read the folder: ${root}`));
    }
    const dirs = [{ name: path.basename(root) || root, path: root, isRoot: true }];
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith('.') || e.name.startsWith('$') || e.name === 'node_modules') continue;
      dirs.push({ name: e.name, path: path.join(root, e.name), isRoot: false });
    }
    const stats = new Map(); // normPath -> { ids:Set, updatedAt, active }
    const stat = (cwd) => {
      const k = normPath(cwd);
      if (!stats.has(k)) stats.set(k, { ids: new Set(), updatedAt: 0, active: 0 });
      return stats.get(k);
    };
    const old = this.#oldVersions();
    for (const s of await this.history.list()) {
      if (!s.cwd || old.has(s.claudeSessionId)) continue;
      const st = stat(s.cwd);
      st.ids.add(s.claudeSessionId);
      st.updatedAt = Math.max(st.updatedAt, s.updatedAt || 0);
    }
    for (const m of this.sessions.values()) {
      const st = stat(m.cwd);
      st.ids.add(m.claudeSessionId || `local:${m.id}`);
      st.updatedAt = Math.max(st.updatedAt, m.updatedAt || 0);
      if (m.status !== 'idle') st.active++;
    }
    const workspaces = dirs.map((d) => {
      const st = stats.get(normPath(d.path));
      let modifiedAt = 0;
      try { modifiedAt = Math.round(fs.statSync(d.path).mtimeMs); } catch { /* không đọc được: để 0 */ }
      return {
        ...d,
        modifiedAt,
        isRepo: fs.existsSync(path.join(d.path, '.git')),
        sessions: st ? st.ids.size : 0,
        active: st ? st.active : 0,
        updatedAt: st ? st.updatedAt : 0,
      };
    });
    workspaces.sort((a, b) => (b.isRoot - a.isRoot) || (b.updatedAt - a.updatedAt)
      || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    // Thư mục cha, để app có dòng ".." đi ra ngoài; null khi đã ở gốc ổ đĩa.
    const up = path.dirname(root);
    return { root, parent: up === root ? null : up, workspaces };
  }

  /** Session của một workspace: session Claude có sẵn gộp với session của hệ thống này. */
  async workspaceSessions(dir) {
    if (typeof dir !== 'string' || !dir.trim()) throw new HttpError(400, t('Thiếu thư mục (path).', 'Missing folder (path).'));
    dir = path.resolve(dir.trim());
    const key = normPath(dir);
    const mine = [...this.sessions.values()].filter((m) => normPath(m.cwd) === key);
    const known = (await this.history.list(dir)).filter((s) => !s.cwd || normPath(s.cwd) === key);
    return { path: dir, sessions: this.#merge(mine, known, dir) };
  }

  /** Session gần đây ở mọi thư mục. `q`: tìm trong tiêu đề, tên thư mục, và nội dung các session đã mở qua app. */
  async recent(q = '') {
    const all = this.#merge([...this.sessions.values()], (await this.history.list()).filter((s) => s.cwd), null);
    const want = fold(q.trim().slice(0, 200));
    if (!want) return { sessions: all.slice(0, 100) };
    const out = [];
    for (const s of all) {
      if (out.length >= 50) break;
      if (fold(s.title).includes(want) || fold(path.basename(s.cwd)).includes(want)) { out.push(s); continue; }
      if (!s.id) continue;
      const events = this.live.get(s.id)?.events || this.store.loadEvents(s.id);
      const hit = events.find((e) => (e.type === 'user' || e.type === 'assistant') && fold(e.text || '').includes(want));
      if (hit) out.push({ ...s, snippet: snippet(hit.text, want) });
    }
    return { sessions: out };
  }

  /** Các nhánh cũ của session đã sửa tin: vẫn còn trên máy, nhưng xem qua nút đổi phiên bản chứ không liệt kê riêng. */
  #oldVersions() {
    const out = new Set();
    for (const m of this.sessions.values()) for (const v of m.versions || []) if (v !== m.claudeSessionId) out.add(v);
    return out;
  }

  /** Gộp session Claude có sẵn với session của hệ thống này; ghim lên đầu, rồi mới nhất trước. */
  #merge(mine, known, dir) {
    const old = this.#oldVersions();
    const byClaude = new Map(mine.filter((m) => m.claudeSessionId).map((m) => [m.claudeSessionId, m]));
    const merged = new Set();
    const out = [];
    const row = (m, s) => ({
      id: m ? m.id : null,
      claudeSessionId: s ? s.claudeSessionId : m.claudeSessionId,
      title: (m && m.title) || (s && s.title) || '',
      cwd: (m && m.cwd) || s?.cwd || dir,
      updatedAt: Math.max(s?.updatedAt || 0, m ? m.updatedAt : 0),
      status: m ? m.status : 'idle',
      mode: m ? m.mode : 'default',
      pinned: Boolean(m?.pinned),
      gitBranch: s?.gitBranch || null,
    });
    for (const s of known) {
      if (old.has(s.claudeSessionId)) continue;
      const m = byClaude.get(s.claudeSessionId);
      if (m) merged.add(m.id);
      out.push(row(m, s));
    }
    for (const m of mine) if (!merged.has(m.id)) out.push(row(m, null));
    return out.sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
  }

  /** null = model mặc định của Claude Code. */
  #model(model) {
    if (model === undefined || model === null || model === '' || model === 'default') return null;
    if (typeof model !== 'string' || !/^[\w.:\-\[\]]{1,100}$/.test(model)) throw new HttpError(400, t('Tên model không hợp lệ.', 'Invalid model name.'));
    return model;
  }

  /** null = mức suy nghĩ mặc định của model. */
  #effort(effort) {
    if (effort === undefined || effort === null || effort === '') return null;
    if (!EFFORTS.includes(effort)) throw new HttpError(400, t(`Mức suy nghĩ không hợp lệ: ${effort}`, `Invalid effort: ${effort}`));
    return effort;
  }

  create({ cwd, title, mode, model }) {
    if (typeof cwd !== 'string' || !cwd.trim()) throw new HttpError(400, t('Thiếu thư mục làm việc (cwd).', 'Missing working folder (cwd).'));
    cwd = cwd.trim();
    let stat;
    try { stat = fs.statSync(cwd); } catch { /* xử lý bên dưới */ }
    if (!stat || !stat.isDirectory()) throw new HttpError(400, t(`Thư mục không tồn tại: ${cwd}`, `Folder does not exist: ${cwd}`));
    mode = mode || 'default';
    model = this.#model(model);
    if (!MODES.includes(mode)) throw new HttpError(400, t(`Chế độ không hợp lệ: ${mode}`, `Invalid mode: ${mode}`));
    const now = Date.now();
    const meta = {
      id: crypto.randomBytes(4).toString('hex'),
      title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : '',
      cwd,
      mode,
      model,
      status: 'idle',
      claudeSessionId: null,
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(meta.id, meta);
    this.#save();
    return this.#view(meta);
  }

  patch(id, { title, mode, model, effort, pinned }) {
    const meta = this.#meta(id);
    if (title !== undefined) {
      if (typeof title !== 'string') throw new HttpError(400, t('title phải là chuỗi.', 'title must be a string.'));
      meta.title = title.trim().slice(0, 80);
    }
    if (model !== undefined) meta.model = this.#model(model);
    if (effort !== undefined) meta.effort = this.#effort(effort);
    if (pinned !== undefined) meta.pinned = Boolean(pinned);
    if (mode !== undefined) {
      if (!MODES.includes(mode)) throw new HttpError(400, t(`Chế độ không hợp lệ: ${mode}`, `Invalid mode: ${mode}`));
      meta.mode = mode;
    }
    this.#save();
    this.#bump(id);
    return this.#view(meta);
  }

  remove(id) {
    const meta = this.#meta(id);
    const live = this.live.get(id);
    if (live) {
      live.abort?.abort();
      this.#denyPending(live, 'Session đã bị xoá.');
      live.removed = true;
      this.#wake(live);
    }
    this.sessions.delete(meta.id);
    this.live.delete(id);
    this.store.removeEvents(id);
    this.store.removeAttachments(id);
    this.#save();
  }

  /** `files`: file gửi kèm từ app, mỗi mục { name, mediaType, data (base64) }. */
  send(id, text, files) {
    const meta = this.#meta(id);
    if (text === undefined || text === null) text = '';
    const parsed = readAttachments(files);
    if (typeof text !== 'string' || (!text.trim() && !parsed.length)) throw new HttpError(400, t('Tin nhắn rỗng.', 'The message is empty.'));
    if (this.#live(id).rewinding) throw new HttpError(409, t('Đang sửa tin cũ, thử lại sau giây lát.', 'An earlier message is being edited. Try again in a moment.'));
    const dir = this.store.attachmentsDir(id);
    return this.#send(meta, text, parsed.map((f) => saveAttachment(dir, f)));
  }

  /** `attachments`: các file đã nằm trong thư mục đính kèm của session. */
  #send(meta, text, attachments = []) {
    const id = meta.id;
    const live = this.#live(id);
    const extra = attachments.length ? { attachments } : {};
    // Claude đang bận: đưa tin vào ngay lượt đang chạy, Claude đọc nó ở bước kế tiếp (như gõ thêm trong lúc
    // Claude Code đang làm việc trên máy tính). Tin nằm ở hàng chờ tới khi Claude thật sự nhận; nếu lượt kết thúc
    // (xong, lỗi hoặc bị dừng) mà tin chưa tới nơi thì các tin còn lại được gộp và gửi thành lượt kế tiếp.
    if (meta.status !== 'idle') {
      if (live.outbox.length >= 20) throw new HttpError(409, t('Đang có quá nhiều tin chờ gửi.', 'Too many messages are already queued.'));
      live.outbox.push({ text, ...extra, uuid: crypto.randomUUID(), sent: false });
      this.#flushOutbox(id, live);
      this.#bump(id);
      return this.#view(meta);
    }
    if (!meta.title) meta.title = (text.trim() || attachments[0].name).replace(/\s+/g, ' ').slice(0, 40);
    const uuid = crypto.randomUUID();
    meta.status = 'running';
    this.#append(id, live, { type: 'user', text, uuid, ...extra });
    live.partial = '';
    live.activity = { kind: 'starting' };
    live.thinking = '';
    live.startedAt = Date.now();
    live.abort = new AbortController();
    const signal = live.abort.signal;

    const dir = this.store.attachmentsDir(id);
    live.canReadFiles = fs.existsSync(dir);
    const run = this.runner({
      text,
      attachments: attachments.map((a) => ({ ...a, path: path.join(dir, a.file) })),
      uuid,
      attachmentsDir: live.canReadFiles ? dir : null,
      effort: meta.effort || null,
      cwd: meta.cwd,
      resume: meta.claudeSessionId,
      mode: meta.mode,
      model: meta.model || null,
      signal,
      onEvent: (ev) => this.#onRunnerEvent(id, ev),
      askPermission: (req, sig) => this.#askPermission(id, req, sig),
      onInject: (fn) => { live.inject = fn; },
    });

    let failed = false;
    Promise.resolve(run)
      .catch((err) => {
        if (!this.sessions.has(id)) return;
        const text = signal.aborted ? t('Đã dừng.', 'Stopped.') : t(`Lỗi: ${err?.message || err}`, `Error: ${err?.message || err}`);
        this.#append(id, live, { type: signal.aborted ? 'stopped' : 'error', text });
        failed = !signal.aborted;
      })
      .finally(() => {
        if (!this.sessions.has(id)) return;
        this.#denyPending(live, 'Lượt chat đã kết thúc.');
        live.partial = '';
        live.abort = null;
        live.inject = null;
        meta.status = 'idle';
        meta.updatedAt = Date.now();
        meta.syncedAt = Date.now();
        this.#save();
        this.#bump(id);
        // Có tin đang chờ: gửi tiếp ngay, kể cả khi lượt vừa rồi bị dừng (gõ lời sửa rồi bấm Dừng là để
        // lời sửa đó có hiệu lực liền). Chưa cần thông báo "đã xong" vì Claude còn làm tiếp.
        if (live.outbox.length) {
          const waiting = live.outbox.splice(0);
          const next = waiting.map((m) => m.text).filter(Boolean).join('\n\n');
          try { this.#send(meta, next, waiting.flatMap((m) => m.attachments || [])); } catch (err) { this.#append(id, live, { type: 'error', text: String(err?.message || err) }); }
          return;
        }
        // Người dùng tự bấm Dừng thì không cần báo lại cho chính họ.
        if (!signal.aborted) {
          const last = live.events[live.events.length - 1];
          const bad = failed || (last?.type === 'result' && !last.ok);
          this.#notify(bad ? 'error' : 'done', meta, live);
        }
      });

    return this.#view(meta);
  }

  /** Bỏ các tin đang chờ mà chưa đưa cho Claude. Tin đã đưa vào lượt đang chạy thì không rút lại được. */
  clearQueue(id) {
    const meta = this.#meta(id);
    const live = this.#live(id);
    const keep = live.outbox.filter((m) => m.sent);
    if (keep.length !== live.outbox.length) { live.outbox = keep; this.#bump(id); }
    return this.#view(meta);
  }

  /** Đưa các tin đang chờ vào lượt đang chạy, theo đúng thứ tự; dừng ở tin đầu tiên chưa đưa được. */
  #flushOutbox(id, live) {
    if (!live.inject) return;
    for (const m of live.outbox) {
      if (m.sent) continue;
      let ok = false;
      const dir = this.store.attachmentsDir(id);
      const attachments = (m.attachments || []).map((a) => ({ ...a, path: path.join(dir, a.file) }));
      // Lượt bắt đầu khi chưa có file nào thì Claude chưa được phép đọc thư mục đính kèm: để tin đó cho lượt sau.
      if (attachments.some((a) => a.kind !== 'image') && !live.canReadFiles) return;
      try { ok = live.inject(m.text, { attachments, uuid: m.uuid }) === true; } catch { /* runner đã đóng */ }
      if (!ok) return;
      m.sent = true;
    }
  }

  /**
   * Sửa tin nhắn `seq` rồi gửi lại từ đó; bỏ `text` thì gửi lại y nguyên (tạo lại câu trả lời).
   * Phần hội thoại từ tin đó trở đi được tách sang nhánh mới; nhánh cũ còn nguyên và xem lại được
   * (switchVersion). File trên máy mà Claude đã sửa thì KHÔNG được hoàn lại.
   */
  async rewind(id, { seq, uuid, text }) {
    const meta = this.#meta(id);
    const live = this.#live(id);
    if (meta.status !== 'idle' || live.rewinding) throw new HttpError(409, t('Claude đang bận. Chờ xong hoặc bấm Dừng rồi thử lại.', 'Claude is busy. Wait for it to finish or stop it, then try again.'));
    const at = live.events.findIndex((e) => e.seq === seq && e.type === 'user' && (!uuid || e.uuid === uuid));
    if (at < 0) throw new HttpError(404, t('Không tìm thấy tin nhắn này. Mở lại cuộc trò chuyện rồi thử lại.', 'This message was not found. Reopen the conversation and try again.'));
    const event = live.events[at];
    if (text === undefined) text = event.text;
    if (typeof text !== 'string' || (!text.trim() && !event.attachments?.length)) throw new HttpError(400, t('Tin nhắn rỗng.', 'The message is empty.'));

    live.rewinding = true;
    try {
      const before = meta.claudeSessionId;
      let branch = null;
      if (before) {
        const target = event.uuid || await this.#findUuid(meta, live, event);
        branch = target ? await this.history.forkBefore(before, meta.cwd, target) : undefined;
        if (branch === undefined) throw new HttpError(409, t('Không sửa được tin này vì nó không nằm riêng trong lịch sử của Claude (ví dụ tin gửi giữa lượt).', "This message cannot be edited because it is not a separate entry in Claude's history (for example, it was sent mid-turn)."));
      }
      if (!this.sessions.has(id)) throw new HttpError(404, t('Session đã bị xoá.', 'This session was removed.'));
      if (before) {
        meta.versions = [...new Set([...(meta.versions || []), before])];
        if (branch) meta.versions.push(branch);
      }
      meta.claudeSessionId = branch;
      live.events = live.events.slice(0, at);
      live.seq = live.events.at(-1)?.seq || 0;
      live.epoch++;
      this.store.replaceEvents(id, live.events);
    } finally {
      live.rewinding = false;
    }
    return this.#send(meta, text, event.attachments || []);
  }

  /** Tin lưu từ trước khi app ghi uuid: dò trong transcript, theo cùng nội dung và cùng thứ tự tính từ cuối. */
  async #findUuid(meta, live, event) {
    const same = (list) => list.filter((e) => e.type === 'user' && e.text === event.text);
    const mine = same(live.events);
    const theirs = same(await this.history.events(meta.claudeSessionId, meta.cwd));
    return theirs[theirs.length - (mine.length - mine.indexOf(event))]?.uuid || null;
  }

  /** Chuyển giữa các nhánh sinh ra khi sửa tin. */
  async switchVersion(id, index) {
    const meta = this.#meta(id);
    const live = this.#live(id);
    if (meta.status !== 'idle' || live.rewinding) throw new HttpError(409, t('Claude đang bận. Chờ xong hoặc bấm Dừng rồi thử lại.', 'Claude is busy. Wait for it to finish or stop it, then try again.'));
    const target = Number.isInteger(index) ? meta.versions?.[index] : undefined;
    if (!target) throw new HttpError(404, t('Không có phiên bản này.', 'No such version.'));
    if (target === meta.claudeSessionId) return this.#view(meta);
    live.rewinding = true;
    const previous = meta.claudeSessionId;
    try {
      meta.claudeSessionId = target;
      if (!await this.#resync(meta, true)) {
        meta.claudeSessionId = previous;
        throw new HttpError(404, t('Phiên bản này không còn trên máy.', 'This version is no longer on the computer.'));
      }
    } finally {
      live.rewinding = false;
    }
    this.#save();
    this.#bump(id);
    return this.#view(meta);
  }

  /** Đường dẫn của một file đính kèm; chỉ nhận đúng tên do máy chủ đặt. */
  attachment(id, file) {
    this.#meta(id);
    const full = path.join(this.store.attachmentsDir(id), file);
    if (!isStoredName(file) || !fs.existsSync(full)) throw new HttpError(404, t('Không có file này.', 'No such file.'));
    const ext = path.extname(file).slice(1);
    const image = file.startsWith('img-');
    return { path: full, kind: image ? 'image' : 'file', mediaType: image ? `image/${ext === 'jpg' ? 'jpeg' : ext}` : '' };
  }

  /** Ảnh đọc từ transcript được ghi ra file để app tải về; file đã có sẵn thì chỉ giữ tham chiếu. */
  #keepAttachments(id, list) {
    const dir = this.store.attachmentsDir(id);
    return list.slice(0, 50).flatMap((a) => {
      if (a.data) {
        try { return [saveAttachment(dir, readAttachments([{ name: 'image', mediaType: a.mediaType, data: a.data }])[0])]; } catch { return []; }
      }
      return [{ kind: 'file', name: a.name, file: a.file, size: a.size || 0 }];
    });
  }

  interrupt(id) {
    const meta = this.#meta(id);
    const live = this.live.get(id);
    if (meta.status === 'idle' || !live?.abort) return this.#view(meta);
    this.#denyPending(live, 'Người dùng đã dừng lượt chat.');
    live.abort.abort();
    return this.#view(meta);
  }

  /** Trả lời một yêu cầu quyền đang chờ. decision: allow | allow_always | deny */
  permission(id, { requestId, decision, message, answers }) {
    const meta = this.#meta(id);
    const live = this.live.get(id);
    const index = live ? live.queue.findIndex((p) => p.request.requestId === requestId) : -1;
    if (index < 0) throw new HttpError(409, t('Yêu cầu quyền này không còn chờ nữa.', 'This permission request is no longer pending.'));
    if (!['allow', 'allow_always', 'deny'].includes(decision)) {
      throw new HttpError(400, t(`Quyết định không hợp lệ: ${decision}`, `Invalid decision: ${decision}`));
    }
    const [pending] = live.queue.splice(index, 1);
    if (!live.queue.length) meta.status = 'running';
    this.#append(id, live, { type: 'permission_resolved', requestId, decision });
    pending.resolve({ decision, message: typeof message === 'string' ? message : '', answers });
    return this.#view(meta);
  }

  /**
   * Long-poll: trả ngay nếu có gì mới so với (after, v), nếu không thì chờ tối đa waitMs.
   */
  async poll(id, { after = 0, v = -1, epoch, waitMs = 25000, signal } = {}) {
    const meta = this.#meta(id);
    const live = this.#live(id);
    // Mở màn chat (after=0): nếu session đã được chat tiếp ở nơi khác (VS Code, terminal) thì nạp lại.
    if (after === 0 && meta.status === 'idle') await this.#resync(meta, false);
    // Lịch sử đã được nạp lại kể từ lần client hỏi trước: con trỏ cũ vô nghĩa, gửi lại từ đầu.
    let reset = false;
    const checkEpoch = () => {
      if (epoch !== undefined && epoch !== live.epoch) { after = 0; v = -1; reset = true; epoch = live.epoch; }
    };
    checkEpoch();
    const fresh = () => live.version !== v || live.events.some((e) => e.seq > after);
    if (!fresh() && waitMs > 0) {
      await new Promise((resolve) => {
        const timer = setTimeout(done, waitMs);
        const watch = setInterval(() => { this.#checkExternal(meta, live); }, this.watchMs);
        function done() {
          clearTimeout(timer);
          clearInterval(watch);
          live.waiters.delete(done);
          signal?.removeEventListener('abort', done);
          resolve();
        }
        live.waiters.add(done);
        // App đóng kết nối (bị đưa xuống nền, mất mạng): thôi chờ ngay, để session không bị coi là đang có người xem.
        if (signal?.aborted) done(); else signal?.addEventListener('abort', done, { once: true });
      });
    }
    if (!signal?.aborted) live.seenAt = Date.now();
    if (live.removed || !this.sessions.has(id)) throw new HttpError(404, t('Session đã bị xoá.', 'This session was removed.'));
    // Trong lúc chờ, lịch sử có thể đã được nạp lại bởi một client khác.
    checkEpoch();
    return {
      session: this.get(id),
      events: live.events.filter((e) => e.seq > after),
      partial: live.partial,
      thinking: meta.status === 'idle' ? '' : (live.thinking || ''), // suy nghĩ đang chạy ra, chưa thành một dòng trong lịch sử
      pending: live.queue.length ? live.queue[0].request : null,
      v: live.version,
      epoch: live.epoch,
      reset,
      limits: this.limits,
      queued: live.outbox.map((m) => [m.text, ...(m.attachments || []).map((a) => `[${a.name}]`)].filter(Boolean).join(' ')),
      // Số tin đầu hàng đã nằm trong lượt đang chạy, Claude sẽ đọc ở bước kế tiếp (không huỷ được nữa).
      queuedSent: live.outbox.filter((m) => m.sent).length,
      // Claude đang làm gì và lượt này đã chạy bao lâu (tính ở máy chủ, để không lệch theo đồng hồ điện thoại).
      activity: meta.status === 'idle' ? null : (live.activity || { kind: 'working' }),
      runningMs: meta.status === 'idle' || !live.startedAt ? 0 : Date.now() - live.startedAt,
    };
  }

  // ---------- nội bộ ----------

  #meta(id) {
    const meta = this.sessions.get(id);
    if (!meta) throw new HttpError(404, t(`Không có session ${id}.`, `No session ${id}.`));
    return meta;
  }

  #view(meta) {
    return { ...meta };
  }

  #live(id) {
    let live = this.live.get(id);
    if (!live) {
      const events = this.store.loadEvents(id);
      live = {
        events,
        seq: events.length ? events[events.length - 1].seq : 0,
        partial: '',
        queue: [], // các yêu cầu quyền đang chờ; app hiện cái đầu tiên
        version: 0,
        epoch: 0,
        waiters: new Set(),
        outbox: [], // tin người dùng gửi trong lúc Claude đang bận, chờ lượt kế tiếp
        seenAt: 0, // lần cuối một app hỏi xong session này
        abort: null,
        removed: false,
      };
      this.live.set(id, live);
    }
    return live;
  }

  /**
   * Session rảnh mà transcript của Claude vừa được ghi thêm: có người đang chat tiếp ở nơi khác.
   * Nạp lại lịch sử; #resync đánh thức các app đang chờ và chúng nhận bản mới (reset).
   */
  async #checkExternal(meta, live) {
    if (live.checking || live.rewinding || meta.status !== 'idle' || !meta.claudeSessionId || !this.sessions.has(meta.id)) return;
    live.checking = true;
    try {
      const written = this.history.mtime ? await this.history.mtime(meta.claudeSessionId, meta.cwd) : null;
      if (written === null) {
        // Không stat được file (nguồn lịch sử không hỗ trợ): hỏi theo cách đầy đủ, nhưng thưa hơn.
        if (Date.now() - (live.fullCheckAt || 0) < 3 * this.watchMs) return;
        live.fullCheckAt = Date.now();
      } else if (written <= (meta.syncedAt || 0) + 2000) {
        return;
      }
      await this.#resync(meta, false);
    } finally {
      live.checking = false;
    }
  }

  /** Dựng lại sự kiện từ transcript của Claude nếu nó mới hơn bản mình đang giữ. */
  async #resync(meta, force) {
    if (!meta.claudeSessionId) return;
    try {
      const info = await this.history.info(meta.claudeSessionId, meta.cwd);
      if (!info) return;
      // Trừ hao 2 giây: Claude có thể ghi transcript ngay sau khi lượt của mình kết thúc.
      if (!force && (info.updatedAt || 0) <= (meta.syncedAt || 0) + 2000) return;
      const raw = await this.history.events(meta.claudeSessionId, meta.cwd);
      if (!this.sessions.has(meta.id) || meta.status !== 'idle' || (this.live.get(meta.id)?.rewinding && !force)) return;
      if (!raw.length && !force) return;
      const live = this.#live(meta.id);
      const base = info.updatedAt || Date.now();
      live.events = raw.map((e, i) => ({ seq: i + 1, ts: base, ...e, ...(e.attachments ? { attachments: this.#keepAttachments(meta.id, e.attachments) } : {}) }));
      live.seq = live.events.length;
      live.epoch++;
      live.version++;
      this.store.replaceEvents(meta.id, live.events);
      meta.syncedAt = Date.now();
      this.#save();
      this.#wake(live);
      return true;
    } catch (err) {
      // Không đọc được lịch sử thì vẫn dùng bản đang có, không chặn người dùng.
      console.error(t(`Không đồng bộ được lịch sử session ${meta.id}: ${err?.message || err}`, `Could not sync the history of session ${meta.id}: ${err?.message || err}`));
    }
  }

  /** Báo ra ngoài, trừ khi có app đang mở session này (đang long-poll, hoặc vừa hỏi xong trong 3 giây). */
  #notify(kind, meta, live) {
    if (live.waiters.size > 0 || Date.now() - live.seenAt < 3000) return;
    try {
      Promise.resolve(this.notify(kind, { sessionId: meta.id, cwd: meta.cwd })).catch(() => {});
    } catch { /* thông báo hỏng không được ảnh hưởng tới lượt chat */ }
  }

  #save() {
    this.store.saveSessions([...this.sessions.values()]);
  }

  #wake(live) {
    for (const w of [...live.waiters]) w();
  }

  #bump(id) {
    const live = this.live.get(id);
    if (!live) return;
    live.version++;
    this.#wake(live);
  }

  #append(id, live, event) {
    const full = { seq: ++live.seq, ts: Date.now(), ...event };
    live.events.push(full);
    this.store.appendEvent(id, full);
    const meta = this.sessions.get(id);
    if (meta) meta.updatedAt = full.ts;
    live.version++;
    this.#wake(live);
    return full;
  }

  #denyPending(live, message) {
    for (const p of live.queue.splice(0)) p.resolve({ decision: 'deny', message, cancelled: true });
  }

  #onRunnerEvent(id, ev) {
    const meta = this.sessions.get(id);
    if (!meta) return;
    const live = this.#live(id);
    if (ev.type === 'activity') {
      const next = { kind: ev.kind, ...(ev.name ? { name: String(ev.name).slice(0, 60) } : {}) };
      if (live.activity?.kind !== next.kind || live.activity?.name !== next.name) { live.activity = next; this.#bump(id); }
      return;
    }
    // Tool chạy xong: Claude đọc kết quả rồi mới làm bước tiếp.
    if (ev.type === 'tool_result') live.activity = { kind: 'working' };
    // Runner sẵn sàng nhận tin giữa lượt: đưa các tin đã xếp hàng từ trước đó.
    if (ev.type === 'ready') {
      this.#flushOutbox(id, live);
      this.#bump(id);
      return;
    }
    // Claude đã nhận các tin chèn giữa lượt: lúc này chúng mới thành một dòng trong lịch sử, đúng vị trí.
    if (ev.type === 'delivered') {
      for (let i = 0; i < ev.count && live.outbox[0]?.sent; i++) {
        const { text, attachments, uuid } = live.outbox.shift();
        this.#append(id, live, { type: 'user', text, uuid, ...(attachments ? { attachments } : {}) });
      }
      return;
    }
    if (ev.type === 'partial') {
      live.partial = ev.text;
      this.#bump(id);
      return;
    }
    if (ev.type === 'init') {
      if (ev.claudeSessionId && ev.claudeSessionId !== meta.claudeSessionId) {
        meta.claudeSessionId = ev.claudeSessionId;
        if (meta.versions && !meta.versions.includes(ev.claudeSessionId)) meta.versions.push(ev.claudeSessionId);
        this.#save();
      }
      return;
    }
    if (ev.type === 'limits') {
      const at = Date.now();
      for (const [type, w] of Object.entries(ev.limits || {})) this.limits[type] = { ...w, at };
      this.#bump(id);
      return;
    }
    if (ev.type === 'context') {
      meta.context = ev.context;
      this.#save();
      this.#bump(id);
      return;
    }
    if (ev.type === 'result' && typeof ev.costUsd === 'number') {
      meta.costUsd = Math.round(((meta.costUsd || 0) + ev.costUsd) * 1e6) / 1e6;
    }
    if (ev.type === 'mode') {
      if (MODES.includes(ev.mode)) { meta.mode = ev.mode; this.#save(); this.#bump(id); }
      return;
    }
    if (ev.type === 'thinking_partial') {
      live.thinking = ev.text;
      this.#bump(id);
      return;
    }
    if (ev.type === 'thinking' || ev.type === 'assistant' || ev.type === 'tool_use') live.thinking = '';
    if (ev.type === 'assistant') live.partial = '';
    this.#append(id, live, ev);
  }

  /** `signal` do SDK cấp: báo khi chính Claude huỷ yêu cầu (không cần người dùng trả lời nữa). */
  #askPermission(id, req, signal) {
    const meta = this.sessions.get(id);
    if (!meta) return Promise.resolve({ decision: 'deny', message: 'Session không còn.' });
    if (signal?.aborted) return Promise.resolve({ decision: 'deny', message: 'Yêu cầu đã bị huỷ.', cancelled: true });
    const live = this.#live(id);
    const request = { requestId: crypto.randomBytes(6).toString('hex'), ...req };
    return new Promise((resolve) => {
      const entry = { request, resolve };
      live.queue.push(entry);
      meta.status = 'waiting';
      this.#append(id, live, { type: 'permission_request', ...request });
      this.#notify('ask', meta, live);
      signal?.addEventListener('abort', () => {
        const i = live.queue.indexOf(entry);
        if (i < 0) return; // đã được trả lời
        live.queue.splice(i, 1);
        if (!live.queue.length && meta.status === 'waiting') meta.status = 'running';
        if (this.sessions.has(id)) {
          this.#append(id, live, { type: 'permission_resolved', requestId: request.requestId, decision: 'cancelled' });
        }
        resolve({ decision: 'deny', message: 'Yêu cầu đã bị huỷ.', cancelled: true });
      }, { once: true });
    });
  }
}

/** Bỏ hoa thường và dấu, để gõ "bao cao" cũng tìm ra "Báo cáo". */
export function fold(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
}

function snippet(text, want) {
  const flat = text.replace(/\s+/g, ' ').trim();
  const at = Math.max(0, fold(flat).indexOf(want) - 30);
  return (at ? '…' : '') + flat.slice(at, at + 120) + (flat.length > at + 120 ? '…' : '');
}
