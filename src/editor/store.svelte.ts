import { type Board, boardId, createBoard, createProject, type Project } from '../model/document';
import { migrateProject } from '../model/migrate';

const STORAGE_KEY = 'slabdraft:document';
const HISTORY_LIMIT = 100;

interface Snapshot {
  project: Project;
  active: number;
}

function loadSaved(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return migrateProject(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** 编辑器状态：项目（多块桌板）、当前桌板、撤销/重做历史、本地自动保存 */
export class Editor {
  project = $state<Project>(loadSaved() ?? createProject());
  active = $state(0);
  selectedFeature = $state<string | null>(null);

  private past: string[] = [];
  private future: string[] = [];
  private last = this.snapshot();
  canUndo = $state(false);
  canRedo = $state(false);
  /** 项目变化并存盘后调用（同步用） */
  onChange: (() => void) | null = null;

  /** 当前桌板 */
  get board(): Board {
    const b = this.project.boards[this.active] ?? this.project.boards[0];
    if (!b) throw new Error('项目里没有桌板');
    return b;
  }

  set board(b: Board) {
    this.project.boards[this.active] = b;
  }

  private snapshot(): string {
    return JSON.stringify({ project: this.project, active: this.active } satisfies Snapshot);
  }

  /** 记录一次变更（由界面在项目变化后调用，已防抖） */
  record() {
    const now = this.snapshot();
    if (now === this.last) return;
    // 只切换当前桌板不算编辑，不进历史
    const prev = JSON.parse(this.last) as Snapshot;
    const sameProject = JSON.stringify(prev.project) === JSON.stringify(this.project);
    if (!sameProject) {
      this.past.push(this.last);
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
      this.future = [];
    }
    this.last = now;
    this.sync();
    this.persist();
  }

  undo() {
    this.record();
    const prev = this.past.pop();
    if (prev === undefined) return;
    this.future.push(this.last);
    this.restore(prev);
  }

  redo() {
    const next = this.future.pop();
    if (next === undefined) return;
    this.past.push(this.last);
    this.restore(next);
  }

  replace(project: Project) {
    this.record();
    this.project = JSON.parse(JSON.stringify(project)) as Project;
    this.active = 0;
    this.selectedFeature = null;
    this.record();
  }

  /** 采用别的设备改过的项目：保留当前桌板和选中的部件，可撤销 */
  applyRemote(project: Project) {
    this.record();
    this.project = JSON.parse(JSON.stringify(project)) as Project;
    this.active = Math.min(this.active, this.project.boards.length - 1);
    if (this.selectedFeature && !this.board.features.some((f) => f.id === this.selectedFeature)) {
      this.selectedFeature = null;
    }
    this.record();
  }

  reset() {
    this.replace(createProject());
  }

  select(index: number) {
    if (index < 0 || index >= this.project.boards.length) return;
    this.active = index;
    this.selectedFeature = null;
  }

  addBoard() {
    this.project.boards.push(createBoard());
    this.select(this.project.boards.length - 1);
  }

  duplicateBoard(index: number) {
    const src = this.project.boards[index];
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src)) as Board;
    copy.id = boardId();
    if (copy.title.name) copy.title.name += ' 副本';
    this.project.boards.splice(index + 1, 0, copy);
    this.select(index + 1);
  }

  removeBoard(index: number) {
    if (this.project.boards.length <= 1) return;
    this.project.boards.splice(index, 1);
    this.select(Math.min(this.active, this.project.boards.length - 1));
  }

  private restore(json: string) {
    this.last = json;
    const s = JSON.parse(json) as Snapshot;
    this.project = s.project;
    this.active = Math.min(s.active, s.project.boards.length - 1);
    if (this.selectedFeature && !this.board.features.some((f) => f.id === this.selectedFeature)) {
      this.selectedFeature = null;
    }
    this.sync();
    this.persist();
  }

  private persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.project));
    } catch {
      // 存储不可用时忽略，不影响编辑
    }
    this.onChange?.();
  }

  private sync() {
    this.canUndo = this.past.length > 0;
    this.canRedo = this.future.length > 0;
  }
}
