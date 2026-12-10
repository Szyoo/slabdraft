// SlabDraft 同步服务：保存一份图纸，多台设备读写同一份。
// 无第三方依赖。版本号（rev）每次写入加一，写入必须带上读到的版本（If-Match），
// 版本对不上就拒绝（412），避免一台设备把另一台的改动盖掉。
import { timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const HISTORY_KEEP = 200;

/**
 * @param {{
 *   dataDir: string;
 *   token: string;
 *   allowedOrigins?: string[];
 *   maxBytes?: number;
 * }} opts
 */
export function createApp(opts) {
  const { dataDir, token } = opts;
  const allowed = new Set(opts.allowedOrigins ?? []);
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  if (!token || token.length < 16) throw new Error('令牌至少 16 个字符');
  const docFile = join(dataDir, 'doc.json');
  const histDir = join(dataDir, 'history');
  const want = Buffer.from(token);

  // 写入串行，读-判断-写不会交叉
  let chain = Promise.resolve();
  /** @template T @param {() => Promise<T>} f @returns {Promise<T>} */
  const serial = (f) => {
    const r = chain.then(f, f);
    chain = r.then(
      () => {},
      () => {},
    );
    return r;
  };

  async function load() {
    try {
      return JSON.parse(await readFile(docFile, 'utf8'));
    } catch (e) {
      if (e && e.code === 'ENOENT') return { rev: 0, project: null, updatedAt: null };
      throw e;
    }
  }

  async function save(cur, project) {
    await mkdir(histDir, { recursive: true });
    // 覆盖前先把当前版本留一份
    if (cur.rev > 0) {
      await writeFile(
        join(histDir, `${String(cur.rev).padStart(8, '0')}.json`),
        JSON.stringify(cur),
      );
    }
    const next = { rev: cur.rev + 1, project, updatedAt: new Date().toISOString() };
    const tmp = `${docFile}.tmp`;
    await writeFile(tmp, JSON.stringify(next));
    await rename(tmp, docFile);
    const files = (await readdir(histDir)).sort();
    for (const f of files.slice(0, Math.max(0, files.length - HISTORY_KEEP))) {
      await rm(join(histDir, f), { force: true });
    }
    return next;
  }

  /** @param {string | undefined} auth */
  function authed(auth) {
    const m = /^Bearer (.+)$/.exec(auth ?? '');
    if (!m) return false;
    const got = Buffer.from(m[1] ?? '');
    return got.length === want.length && timingSafeEqual(got, want);
  }

  /** 超过大小限制时把剩下的读完丢掉再报 413，不断开连接，客户端才收得到回复 */
  function readBody(req) {
    return new Promise((resolve, reject) => {
      const parts = [];
      let n = 0;
      let big = false;
      req.on('data', (c) => {
        n += c.length;
        if (n > maxBytes) big = true;
        else parts.push(c);
      });
      req.on('end', () => {
        if (big) reject(Object.assign(new Error('太大'), { status: 413 }));
        else resolve(Buffer.concat(parts).toString('utf8'));
      });
      req.on('error', reject);
    });
  }

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const cors = {};
    if (origin && allowed.has(origin)) {
      cors['access-control-allow-origin'] = origin;
      cors.vary = 'Origin';
    }
    const send = (status, body, extra = {}) => {
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      res.writeHead(status, {
        'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
        'cache-control': 'no-store',
        ...cors,
        ...extra,
      });
      res.end(text);
    };
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      if (req.method === 'OPTIONS') {
        return send(204, '', {
          'access-control-allow-methods': 'GET, PUT, OPTIONS',
          'access-control-allow-headers': 'authorization, content-type, if-match',
          'access-control-max-age': '600',
        });
      }
      if (url.pathname === '/healthz') return send(200, 'ok');
      if (url.pathname !== '/api/doc') return send(404, { error: '没有这个接口' });
      if (!authed(req.headers.authorization)) return send(401, { error: '令牌不对' });

      if (req.method === 'GET') {
        const d = await load();
        return send(200, d);
      }
      if (req.method === 'PUT') {
        const ifMatch = req.headers['if-match'];
        if (ifMatch === undefined || !/^\d+$/.test(ifMatch)) {
          return send(428, { error: '需要 If-Match 版本号' });
        }
        let body;
        try {
          body = JSON.parse(await readBody(req));
        } catch (e) {
          if (e && e.status === 413) return send(413, { error: '图纸太大' });
          return send(400, { error: '内容不是合法 JSON' });
        }
        const p = body?.project;
        if (!p || typeof p !== 'object' || !Array.isArray(p.boards) || p.boards.length === 0) {
          return send(400, { error: '不是图纸项目' });
        }
        const out = await serial(async () => {
          const cur = await load();
          if (cur.rev !== Number(ifMatch)) return { conflict: cur.rev };
          return { saved: await save(cur, p) };
        });
        if ('conflict' in out) return send(412, { rev: out.conflict, error: '版本已过期' });
        return send(200, { rev: out.saved.rev, updatedAt: out.saved.updatedAt });
      }
      return send(405, { error: '不支持的方法' });
    } catch (e) {
      console.error(e);
      if (!res.headersSent) send(500, { error: '服务出错' });
    }
  });
}
