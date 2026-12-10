/// <reference types="node" />
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.mjs';

const TOKEN = 'test-token-0123456789';
const ORIGIN = 'https://pages.example.com';
const project = (name: string) => ({ version: 4, boards: [{ id: 'b', title: { name } }] });

let dir: string;
let server: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sd-sync-'));
  server = createApp({ dataDir: dir, token: TOKEN, allowedOrigins: [ORIGIN], maxBytes: 5000 });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((r) => server.close(r));
  await rm(dir, { recursive: true, force: true });
});

const auth = { authorization: `Bearer ${TOKEN}` };
const put = (rev: number | string | null, body: unknown, headers: Record<string, string> = auth) =>
  fetch(`${base}/api/doc`, {
    method: 'PUT',
    headers: {
      ...headers,
      'content-type': 'application/json',
      ...(rev === null ? {} : { 'if-match': String(rev) }),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('同步服务', () => {
  it('没有令牌或令牌不对一律拒绝，健康检查除外', async () => {
    expect((await fetch(`${base}/api/doc`)).status).toBe(401);
    expect(
      (await fetch(`${base}/api/doc`, { headers: { authorization: 'Bearer x' } })).status,
    ).toBe(401);
    expect((await put(0, { project: project('a') }, {})).status).toBe(401);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    expect((await fetch(`${base}/nope`)).status).toBe(404);
  });

  it('空库返回 rev 0；写入后版本递增，读到同样的内容', async () => {
    const empty = await (await fetch(`${base}/api/doc`, { headers: auth })).json();
    expect(empty).toMatchObject({ rev: 0, project: null });
    const w1 = await put(0, { project: project('一') });
    expect(w1.status).toBe(200);
    expect((await w1.json()).rev).toBe(1);
    const w2 = await put(1, { project: project('二') });
    expect((await w2.json()).rev).toBe(2);
    const got = await (await fetch(`${base}/api/doc`, { headers: auth })).json();
    expect(got.rev).toBe(2);
    expect(got.project.boards[0].title.name).toBe('二');
  });

  it('版本过期时返回 412 和当前版本，不覆盖', async () => {
    await put(0, { project: project('一') });
    await put(1, { project: project('二') });
    const stale = await put(1, { project: project('过期的') });
    expect(stale.status).toBe(412);
    expect((await stale.json()).rev).toBe(2);
    const got = await (await fetch(`${base}/api/doc`, { headers: auth })).json();
    expect(got.project.boards[0].title.name).toBe('二');
  });

  it('同时写入只有一个成功', async () => {
    await put(0, { project: project('起') });
    const rs = await Promise.all([1, 2, 3, 4].map((i) => put(1, { project: project(`并发${i}`) })));
    const codes = rs.map((r) => r.status).sort();
    expect(codes).toEqual([200, 412, 412, 412]);
  });

  it('请求不合法时拒绝', async () => {
    expect((await put(null, { project: project('a') })).status).toBe(428);
    expect((await put('abc', { project: project('a') })).status).toBe(428);
    expect((await put(0, 'not json')).status).toBe(400);
    expect((await put(0, { project: { boards: [] } })).status).toBe(400);
    expect((await put(0, { project: 'x' })).status).toBe(400);
    expect((await put(0, { project: project('x'.repeat(6000)) })).status).toBe(413);
  });

  it('覆盖前留历史版本', async () => {
    await put(0, { project: project('一') });
    await put(1, { project: project('二') });
    await put(2, { project: project('三') });
    const hist = await readdir(join(dir, 'history'));
    expect(hist).toEqual(['00000001.json', '00000002.json']);
  });

  it('只允许配置里的页面跨域访问，预检不需要令牌', async () => {
    const ok = await fetch(`${base}/api/doc`, { method: 'OPTIONS', headers: { origin: ORIGIN } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(ok.headers.get('access-control-allow-headers')).toContain('if-match');
    const bad = await fetch(`${base}/api/doc`, {
      method: 'OPTIONS',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
    const r = await fetch(`${base}/api/doc`, { headers: { ...auth, origin: ORIGIN } });
    expect(r.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('令牌太短时不启动', () => {
    expect(() => createApp({ dataDir: dir, token: 'short' })).toThrow();
  });
});
