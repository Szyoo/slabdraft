import { describe, expect, it } from 'vitest';
import { createProject, type Project } from '../../src/model/document';
import { RevisionConflict, SyncEngine, type SyncFile, type SyncHost } from '../../src/sync/engine';

/** 内存里的“共享文件”，两个设备共用 */
function sharedFile() {
  let text = '';
  let modified = 1;
  const file: SyncFile = {
    name: 'x.json',
    async read() {
      return { text, modified };
    },
    async write(t, expect) {
      if (expect !== modified) throw new RevisionConflict();
      text = t;
      modified += 1;
      return modified;
    },
  };
  const set = (t: string) => {
    text = t;
    modified += 1;
  };
  return { file, raw: () => text, set };
}

/** 一台设备：自己的项目 + 同步引擎 */
function device(file: SyncFile, project: Project = createProject()) {
  const st = { project };
  const host: SyncHost = {
    json: () => JSON.stringify(st.project),
    text: () => JSON.stringify(st.project, null, 2),
    apply: (p) => {
      st.project = JSON.parse(JSON.stringify(p));
    },
  };
  return { st, engine: new SyncEngine(file, host) };
}

/** 第二台连接：文件里已有内容时采用文件的 */
async function join(d: ReturnType<typeof device>) {
  if ((await d.engine.attach()) === 'differs') d.engine.adoptRemote();
}

const title = (d: { st: { project: Project } }) => d.st.project.boards[0]?.title.name;
const edit = (d: { st: { project: Project } }, name: string) => {
  const b = d.st.project.boards[0];
  if (b) b.title.name = name;
};

describe('多设备同步', () => {
  it('空文件首次连接写入本机，另一台连接后看到同一份', async () => {
    const s = sharedFile();
    const a = device(s.file);
    edit(a, '图A');
    expect(await a.engine.attach()).toBe('pushed');
    const b = device(s.file);
    expect(await b.engine.attach()).toBe('differs');
    b.engine.adoptRemote();
    expect(title(b)).toBe('图A');
    expect(await b.engine.pull()).toBe('same');
  });

  it('一台改了，另一台拉取到；本机没改时不会写回', async () => {
    const s = sharedFile();
    const a = device(s.file);
    await a.engine.attach();
    const b = device(s.file);
    await join(b);
    edit(a, '改过');
    expect(await a.engine.push()).toBe('pushed');
    expect(await b.engine.pull()).toBe('pulled');
    expect(title(b)).toBe('改过');
    expect(await b.engine.push()).toBe('same');
  });

  it('两台同时改产生冲突，选对方的或保留本机的', async () => {
    const s = sharedFile();
    const a = device(s.file);
    await a.engine.attach();
    const b = device(s.file);
    await join(b);
    edit(a, '来自A');
    await a.engine.push();
    edit(b, '来自B');
    expect(await b.engine.pull()).toBe('conflict');
    b.engine.adoptRemote();
    expect(title(b)).toBe('来自A');
    // 再来一轮：保留本机
    edit(a, 'A又改');
    edit(b, 'B又改');
    await a.engine.push();
    expect(await b.engine.push()).toBe('conflict');
    await b.engine.keepLocal();
    expect(JSON.parse(s.raw()).boards[0].title.name).toBe('B又改');
    // A 的改动已先写进文件、本机没有未同步的内容，直接拿到 B 的版本
    expect(await a.engine.pull()).toBe('pulled');
    expect(title(a)).toBe('B又改');
  });

  it('读和写之间别的设备先写了，不覆盖，交给用户选', async () => {
    const s = sharedFile();
    const a = device(s.file);
    await a.engine.attach();
    const b = device(s.file);
    await join(b);
    edit(a, 'A改');
    // 模拟：A 读完版本后，B 抢先写入
    const realRead = s.file.read;
    s.file.read = async () => {
      s.file.read = realRead;
      const r = await realRead();
      edit(b, 'B抢先');
      await b.engine.push();
      return r;
    };
    expect(await a.engine.push()).toBe('conflict');
    expect(JSON.parse(s.raw()).boards[0].title.name).toBe('B抢先');
  });

  it('刷新后恢复对账状态，不把已同步的内容当冲突', async () => {
    const s = sharedFile();
    const a = device(s.file);
    edit(a, '图');
    await a.engine.attach();
    const again = new SyncEngine(s.file, {
      json: () => JSON.stringify(a.st.project),
      text: () => '',
      apply: () => {},
    });
    again.restore(a.engine.state);
    expect(await again.pull()).toBe('same');
    expect(await again.push()).toBe('same');
  });

  it('文件被同步软件写到一半时解析失败，不会覆盖', async () => {
    const s = sharedFile();
    const a = device(s.file);
    await a.engine.attach();
    s.set('{"version":4,"boards":[');
    await expect(a.engine.pull()).rejects.toBeInstanceOf(SyntaxError);
    expect(s.raw()).toBe('{"version":4,"boards":[');
  });
});
