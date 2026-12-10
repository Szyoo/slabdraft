import { RevisionConflict, type SyncFile } from './engine';

export interface SyncConfig {
  url: string;
  token: string;
}

/** 整理服务器地址：要 https（本机调试可用 http），去掉末尾斜杠和 /api/doc；不合法返回 null */
export function normalizeUrl(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return null;
  const path = u.pathname.replace(/\/api\/doc\/?$/, '').replace(/\/+$/, '');
  return `${u.origin}${path}`;
}

/** 服务器上的同步文件（接口见 server/README.md） */
export function httpFile(cfg: SyncConfig): SyncFile {
  const endpoint = `${cfg.url}/api/doc`;
  const auth = { authorization: `Bearer ${cfg.token}` };

  async function call(init: RequestInit): Promise<Response> {
    let r: Response;
    try {
      r = await fetch(endpoint, { ...init, cache: 'no-store' });
    } catch {
      throw new Error('连不上同步服务器');
    }
    if (r.status === 401) throw new Error('令牌不对');
    return r;
  }

  return {
    name: new URL(cfg.url).host,
    async read() {
      const r = await call({ headers: auth });
      if (!r.ok) throw new Error(`服务器返回 ${r.status}`);
      const d = (await r.json()) as { rev: number; project: unknown };
      return { text: d.project ? JSON.stringify(d.project) : '', modified: d.rev };
    },
    async write(text, expect) {
      const r = await call({
        method: 'PUT',
        headers: { ...auth, 'content-type': 'application/json', 'if-match': String(expect) },
        body: `{"project":${text}}`,
      });
      if (r.status === 412) throw new RevisionConflict();
      if (!r.ok) throw new Error(`服务器返回 ${r.status}`);
      return ((await r.json()) as { rev: number }).rev;
    },
  };
}
