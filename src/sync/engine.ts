import type { Project } from '../model/document';
import { migrateProject } from '../model/migrate';

/** 写入时服务器上的版本已被别的设备改过 */
export class RevisionConflict extends Error {
  constructor() {
    super('版本已过期');
  }
}

/** 同步的存放处：一份带版本号的图纸（modified 即版本号，每次写入加一） */
export interface SyncFile {
  name: string;
  read(): Promise<{ text: string; modified: number }>;
  /** 按读到的版本号 expect 写入，返回新版本号；版本已变则抛 RevisionConflict */
  write(text: string, expect: number): Promise<number>;
}

export interface SyncHost {
  /** 本机当前项目的规范 JSON（用来比较是否有变化） */
  json(): string;
  /** 用文件里的项目替换本机 */
  apply(project: Project): void;
  /** 写进文件的文本 */
  text(): string;
}

export type SyncResult = 'same' | 'pulled' | 'pushed' | 'conflict';

/** 把文本解析成规范 JSON 与项目；空文件返回 null */
export function parseSynced(text: string): { json: string; project: Project } | null {
  if (text.trim() === '') return null;
  const project = migrateProject(JSON.parse(text));
  return { json: JSON.stringify(project), project };
}

/**
 * 两台设备编辑同一份文件的对账：
 * - seen：上次看到的版本号；synced：上次与服务器一致时的项目 JSON
 * - 文件变了而本机没改 → 拉取；本机改了而文件没变 → 写入；两边都改了 → 冲突，由用户选
 */
export class SyncEngine {
  private seen = 0;
  private synced = '';
  /** 冲突或首次连接时，文件里的内容 */
  pending: { json: string; project: Project; modified: number } | null = null;

  constructor(
    readonly file: SyncFile,
    private host: SyncHost,
  ) {}

  /** 对账状态，刷新页面后可恢复，不必重新选冲突 */
  get state(): { seen: number; synced: string } {
    return { seen: this.seen, synced: this.synced };
  }

  restore(s: { seen: number; synced: string }) {
    this.seen = s.seen;
    this.synced = s.synced;
  }

  /** 首次连接：空文件直接写入本机内容；一致则接上；不同则返回 differs 让用户选 */
  async attach(): Promise<'pushed' | 'same' | 'differs'> {
    const { text, modified } = await this.file.read();
    const remote = parseSynced(text);
    if (!remote) {
      try {
        await this.writeLocal(modified);
        return 'pushed';
      } catch (e) {
        if (!(e instanceof RevisionConflict)) throw e;
        // 刚好有别的设备先写了：当作文件里已有内容
        const again = await this.file.read();
        const r = parseSynced(again.text);
        if (!r) throw e;
        this.pending = { ...r, modified: again.modified };
        return 'differs';
      }
    }
    if (remote.json === this.host.json()) {
      this.seen = modified;
      this.synced = remote.json;
      return 'same';
    }
    this.pending = { ...remote, modified };
    return 'differs';
  }

  /** 看文件有没有被别的设备改过 */
  async pull(): Promise<SyncResult> {
    const { text, modified } = await this.file.read();
    if (modified === this.seen) return 'same';
    const remote = parseSynced(text);
    if (!remote) return 'same';
    if (remote.json === this.synced) {
      this.seen = modified;
      return 'same';
    }
    if (this.host.json() !== this.synced) {
      this.pending = { ...remote, modified };
      return 'conflict';
    }
    this.take({ ...remote, modified });
    return 'pulled';
  }

  /** 本机有改动就写进文件 */
  async push(): Promise<SyncResult> {
    const local = this.host.json();
    if (local === this.synced) return 'same';
    const { text, modified } = await this.file.read();
    if (modified !== this.seen) {
      const remote = parseSynced(text);
      if (remote && remote.json === local) {
        this.seen = modified;
        this.synced = local;
        return 'same';
      }
      if (remote && remote.json !== this.synced) {
        this.pending = { ...remote, modified };
        return 'conflict';
      }
    }
    try {
      await this.writeLocal(modified);
    } catch (e) {
      if (!(e instanceof RevisionConflict)) throw e;
      // 读和写之间别的设备写了：重新读来，交给用户选
      const again = await this.file.read();
      const r = parseSynced(again.text);
      if (!r) throw e;
      this.pending = { ...r, modified: again.modified };
      return 'conflict';
    }
    return 'pushed';
  }

  /** 采用服务器上的版本（首次连接选了替换，或冲突时选对方的） */
  adoptRemote() {
    if (this.pending) this.take(this.pending);
  }

  /** 保留本机的版本，覆盖服务器上的（冲突时选本机的）；期间又被改过则抛 RevisionConflict，需再选一次 */
  async keepLocal() {
    const expect = this.pending?.modified ?? this.seen;
    try {
      await this.writeLocal(expect);
      this.pending = null;
    } catch (e) {
      if (e instanceof RevisionConflict) {
        const again = await this.file.read();
        const r = parseSynced(again.text);
        if (r) this.pending = { ...r, modified: again.modified };
      }
      throw e;
    }
  }

  private take(r: { json: string; project: Project; modified: number }) {
    this.host.apply(r.project);
    // apply 后以本机实际的规范 JSON 为准
    this.synced = this.host.json();
    this.seen = r.modified;
    this.pending = null;
  }

  private async writeLocal(expect: number) {
    const json = this.host.json();
    this.seen = await this.file.write(this.host.text(), expect);
    this.synced = json;
  }
}
