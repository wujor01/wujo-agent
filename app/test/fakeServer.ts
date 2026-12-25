import type { ChatEvent, Pending, PollResult, Session } from '../src/api';

type Call = { method: string; path: string; query: URLSearchParams; body: any; token: string };
type Reply = { status: number; body: unknown };

const json = (status: number, body: unknown): Reply => ({ status, body });

/** Mạng giả: `fetch` chỉ nối được tới các máy chủ đã thêm vào đây. */
export class FakeNetwork {
  servers = new Map<string, FakeServer>();
  /** Mọi địa chỉ (host:cổng) app đã thử nối, kể cả địa chỉ không có máy chủ. */
  tried: string[] = [];

  add(address: string, server: FakeServer): this {
    this.servers.set(address, server);
    return this;
  }

  install(): this {
    globalThis.fetch = (async (input: string, init: RequestInit = {}) => {
      const url = new URL(input);
      this.tried.push(url.host);
      const server = this.servers.get(url.host);
      if (!server || server.down) throw new TypeError('Network request failed');
      const { status, body } = await server.handle({
        method: init.method || 'GET',
        path: url.pathname.replace(/^\/api/, ''),
        query: url.searchParams,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        token: String((init.headers as Record<string, string>).Authorization || '').replace('Bearer ', ''),
      }, init.signal as AbortSignal);
      return { ok: status < 400, status, json: async () => body };
    }) as unknown as typeof fetch;
    return this;
  }
}

/**
 * Máy chủ WujoAgent giả, giữ trạng thái của một session. Nó theo đúng giao thức ở server/src/http.js và
 * server/src/manager.js: long-poll với (after, v, epoch), 401 khi sai token, 409 khi yêu cầu quyền không còn chờ.
 * Đổi API ở server thì sửa cả ở đây.
 */
export class FakeServer {
  token = 'token-dung-12';
  down = false;
  app = 'claude-sessions';
  calls: Call[] = [];

  session: Session = {
    id: 's1', title: 'Sửa lỗi đăng nhập', cwd: '/home/wujo/shop', mode: 'default', status: 'idle', model: null,
    claudeSessionId: 'claude-1', createdAt: 1, updatedAt: 1,
  };
  events: ChatEvent[] = [];
  partial = '';
  pending: Pending | null = null;
  queued: string[] = [];
  /** Lỗi trả về cho lần gửi tin kế tiếp. */
  failNextSend: Reply | null = null;

  private version = 1;
  private waiters = new Set<() => void>();

  /** Các lần gọi tới một đường dẫn, để kiểm tra app đã gửi gì. */
  sent(method: string, path: string): Call[] {
    return this.calls.filter((c) => c.method === method && c.path === path);
  }

  /** Đổi trạng thái rồi đánh thức các long-poll đang chờ. */
  update(change: Partial<Pick<FakeServer, 'partial' | 'pending' | 'queued'>> & { session?: Partial<Session> } = {}) {
    const { session, ...rest } = change;
    Object.assign(this, rest);
    if (session) this.session = { ...this.session, ...session };
    this.version++;
    this.wake();
  }

  append(...events: Omit<ChatEvent, 'seq' | 'ts'>[]) {
    for (const e of events) this.events.push({ ...e, seq: this.events.length + 1, ts: Date.now() });
    this.update();
  }

  /** Claude xin dùng một tool và lượt chat dừng lại chờ duyệt. */
  askPermission(request: Partial<Pending> = {}) {
    this.update({
      session: { status: 'waiting' },
      pending: {
        requestId: 'r1', toolName: 'Bash', input: { command: 'npm test' }, title: 'Claude muốn chạy npm test',
        description: '', reason: '', canAlways: true, ...request,
      },
    });
  }

  /** Tắt máy chủ: các long-poll đang treo bị đứt. */
  goDown() { this.down = true; this.wake(); }

  private wake() {
    const all = [...this.waiters];
    this.waiters.clear();
    for (const w of all) w();
  }

  async handle(call: Call, signal: AbortSignal): Promise<Reply> {
    this.calls.push(call);
    const { method, path, body, query } = call;
    if (path === '/health') return json(200, { ok: true, app: this.app });
    if (call.token !== this.token) return json(401, { error: 'Sai token.' });

    switch (`${method} ${path}`) {
      case 'GET /info': return json(200, { name: 'PC-Wujo', home: '/home/wujo', platform: 'linux', version: '1.0.11', latest: '1.0.11' });
      case 'GET /dirs': return query.get('path')
        ? json(200, { path: query.get('path'), parent: '/home', dirs: [{ name: 'shop', path: '/home/wujo/shop' }] })
        : json(200, { path: '', parent: null, dirs: [{ name: 'Home', path: '/home/wujo' }] });
      case 'GET /workspaces': return json(200, {
        root: query.get('root'), parent: null,
        workspaces: [{ name: 'shop', path: '/home/wujo/shop', isRoot: false, isRepo: true, sessions: 1, active: 0, updatedAt: 1, modifiedAt: 1 }],
      });
      case 'GET /workspace-sessions': return json(200, {
        path: query.get('path'),
        sessions: [{ ...this.session, gitBranch: 'main' }],
      });
      case 'GET /git': return json(200, { repo: false });
      case 'POST /sessions':
        this.session = { ...this.session, id: 's2', title: '', cwd: body.cwd, claudeSessionId: null };
        return json(201, { session: this.session });
      default:
    }

    const [, , id, sub] = path.split('/');
    if (!path.startsWith('/sessions/') || id !== this.session.id) return json(404, { error: 'Không có đường dẫn này.' });
    switch (`${method} ${sub || ''}`) {
      case 'GET events': return this.poll(query, signal);
      case 'GET capabilities': return json(200, { models: [], commands: [], mcp: [] });
      case 'PATCH ':
        this.update({ session: body });
        return json(200, { session: this.session });
      case 'POST messages': {
        const fail = this.failNextSend;
        if (fail) { this.failNextSend = null; return fail; }
        if (this.session.status === 'idle') {
          this.session = { ...this.session, status: 'running' };
          this.append({ type: 'user', text: body.text });
        } else this.update({ queued: [...this.queued, body.text] });
        return json(202, { session: this.session });
      }
      case 'POST permission':
        if (this.pending?.requestId !== body.requestId) return json(409, { error: 'Yêu cầu quyền này không còn chờ nữa.' });
        this.pending = null;
        this.session = { ...this.session, status: 'running' };
        this.append({ type: 'permission_resolved', requestId: body.requestId, decision: body.decision });
        return json(200, { session: this.session });
      case 'POST interrupt':
        this.pending = null;
        this.session = { ...this.session, status: 'idle' };
        this.append({ type: 'stopped', text: 'Đã dừng.' });
        return json(200, { session: this.session });
      case 'DELETE queue':
        this.update({ queued: [] });
        return json(200, { session: this.session });
      default: return json(404, { error: 'Không có đường dẫn này.' });
    }
  }

  private async poll(query: URLSearchParams, signal: AbortSignal): Promise<Reply> {
    const after = Number(query.get('after'));
    if (Number(query.get('v')) === this.version && !this.events.some((e) => e.seq > after)) {
      await new Promise<void>((resolve, reject) => {
        this.waiters.add(resolve);
        signal.addEventListener('abort', () => { this.waiters.delete(resolve); reject(new Error('aborted')); });
      });
    }
    if (this.down) throw new TypeError('Network request failed');
    const running = this.session.status !== 'idle';
    const result: PollResult = {
      session: this.session, events: this.events.filter((e) => e.seq > after), partial: this.partial, thinking: '',
      pending: this.pending, v: this.version, epoch: 0, reset: false, limits: {}, queued: this.queued, queuedSent: 0,
      activity: running ? { kind: 'working' } : null, runningMs: running ? 1000 : 0,
    };
    return json(200, result);
  }
}
