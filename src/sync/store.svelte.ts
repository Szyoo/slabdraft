import type { Editor } from '../editor/store.svelte';
import { RevisionConflict, SyncEngine, type SyncResult } from './engine';
import { httpFile, normalizeUrl, type SyncConfig } from './http';

const STATE_KEY = 'slabdraft:sync-state';
const CONFIG_KEY = 'slabdraft:sync-config';
const POLL_MS = 4000;
const PUSH_DELAY_MS = 800;

export type SyncStatus = 'off' | 'ready' | 'saving' | 'error';

function readConfig(): SyncConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as SyncConfig | null;
    return c && typeof c.url === 'string' && typeof c.token === 'string' ? c : null;
  } catch {
    return null;
  }
}

/** 与服务器上的同一份图纸保持同步：本机改动写上去，别的设备的改动读下来 */
export class SyncStore {
  status = $state<SyncStatus>('off');
  /** 服务器地址（主机名） */
  name = $state('');
  message = $state('');
  /** 最近一次与服务器对上的时间 */
  at = $state<number | null>(null);

  private engine: SyncEngine | null = null;
  private busy = false;
  private pushTimer: ReturnType<typeof setTimeout> | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;

  constructor(private editor: Editor) {
    editor.onChange = () => this.schedulePush();
  }

  /** 页面打开时，配置过服务器就接着用 */
  async init() {
    const cfg = readConfig();
    if (!cfg) return;
    try {
      await this.start(cfg, false);
    } catch (e) {
      this.name = new URL(cfg.url).host;
      this.fail(e);
      this.begin();
    }
  }

  /** 连接服务器；地址或令牌不对时返回原因 */
  async connect(urlInput: string, token: string): Promise<string | null> {
    const url = normalizeUrl(urlInput);
    if (!url) return '服务器地址要以 https:// 开头';
    if (token.trim().length < 8) return '请填写令牌';
    const cfg = { url, token: token.trim() };
    this.stop();
    localStorage.removeItem(STATE_KEY);
    try {
      await this.start(cfg, true);
      return this.status === 'off' ? '已取消' : null;
    } catch (e) {
      this.status = 'off';
      return e instanceof Error ? e.message : String(e);
    }
  }

  async disconnect() {
    this.stop();
    this.engine = null;
    this.name = '';
    this.at = null;
    this.message = '';
    this.status = 'off';
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(CONFIG_KEY);
  }

  /** 立即与服务器对一次账 */
  async syncNow() {
    await this.tick();
  }

  schedulePush() {
    if (!this.engine) return;
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => void this.tick(), PUSH_DELAY_MS);
  }

  private host() {
    const ed = this.editor;
    return {
      json: () => JSON.stringify(ed.project),
      text: () => JSON.stringify(ed.project, null, 2),
      apply: (p: Parameters<Editor['applyRemote']>[0]) => ed.applyRemote(p),
    };
  }

  private async start(cfg: SyncConfig, first: boolean) {
    const file = httpFile(cfg);
    const engine = new SyncEngine(file, this.host());
    const saved = readState();
    if (!first && saved) {
      // 刷新后接着对账，不必重新选
      engine.restore(saved);
    } else {
      const r = await engine.attach();
      if (r === 'differs') {
        const ok = confirm(
          '服务器上已经有一份图纸，和本机的不同。\n\n确定：用服务器上的图纸替换本机（可撤销）\n取消：不连接',
        );
        if (!ok) {
          this.status = 'off';
          return;
        }
        engine.adoptRemote();
      }
    }
    this.engine = engine;
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
    this.name = file.name;
    this.status = 'ready';
    this.message = '';
    this.at = Date.now();
    this.save();
    this.begin();
    await this.tick();
  }

  private begin() {
    this.stop();
    this.poll = setInterval(() => {
      if (!document.hidden) void this.tick();
    }, POLL_MS);
    window.addEventListener('focus', this.onFocus);
    document.addEventListener('visibilitychange', this.onFocus);
  }

  private stop() {
    if (this.poll) clearInterval(this.poll);
    if (this.pushTimer) clearTimeout(this.pushTimer);
    this.poll = this.pushTimer = null;
    window.removeEventListener('focus', this.onFocus);
    document.removeEventListener('visibilitychange', this.onFocus);
  }

  private onFocus = () => {
    if (!document.hidden) void this.tick();
  };

  /** 先看文件有没有别处的改动，再把本机的改动写进去 */
  private async tick() {
    const engine = this.engine;
    if (!engine || this.busy) return;
    this.busy = true;
    try {
      if (this.status === 'error') this.status = 'ready';
      let r: SyncResult = await engine.pull();
      if (r === 'conflict') await this.conflict(engine);
      else {
        this.status = 'saving';
        r = await engine.push();
        if (r === 'conflict') await this.conflict(engine);
      }
      this.status = 'ready';
      this.message = '';
      this.at = Date.now();
      this.save();
    } catch (e) {
      if (e instanceof SyntaxError) {
        // 内容读到一半不完整，下次再试
        this.status = 'ready';
      } else this.fail(e);
    } finally {
      this.busy = false;
    }
  }

  private async conflict(engine: SyncEngine) {
    for (let i = 0; i < 3; i++) {
      const useRemote = confirm(
        '另一台设备也改了这份图纸，和本机的改动冲突。\n\n确定：用服务器上的图纸替换本机（本机改动可撤销找回）\n取消：保留本机的，覆盖服务器上的',
      );
      if (useRemote) return engine.adoptRemote();
      try {
        return await engine.keepLocal();
      } catch (e) {
        // 选择期间又被别的设备改了，换成最新的再问一次
        if (!(e instanceof RevisionConflict)) throw e;
      }
    }
  }

  private save() {
    if (!this.engine) return;
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(this.engine.state));
    } catch {
      // 存储不可用时下次重新对账
    }
  }

  private fail(e: unknown) {
    this.status = 'error';
    this.message = e instanceof Error ? e.message : String(e);
  }
}

function readState(): { seen: number; synced: string } | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as { seen: number; synced: string };
    return typeof s.seen === 'number' && typeof s.synced === 'string' ? s : null;
  } catch {
    return null;
  }
}
