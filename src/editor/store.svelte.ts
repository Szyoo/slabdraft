import { createDocument, type SlabDocument } from '../model/document';

const STORAGE_KEY = 'slabdraft:document';
const HISTORY_LIMIT = 100;

function clone(doc: SlabDocument): SlabDocument {
  return JSON.parse(JSON.stringify(doc)) as SlabDocument;
}

function loadSaved(): SlabDocument | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const doc = JSON.parse(raw) as SlabDocument;
    return doc.version === createDocument().version ? doc : null;
  } catch {
    return null;
  }
}

/** 编辑器状态：当前图纸、撤销/重做历史、本地自动保存 */
export class Editor {
  doc = $state<SlabDocument>(loadSaved() ?? createDocument());
  selectedFeature = $state<string | null>(null);

  private past: string[] = [];
  private future: string[] = [];
  private last = JSON.stringify(this.doc);
  canUndo = $state(false);
  canRedo = $state(false);

  /** 记录一次变更（由界面在文档变化后调用，已防抖） */
  record() {
    const now = JSON.stringify(this.doc);
    if (now === this.last) return;
    this.past.push(this.last);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.last = now;
    this.sync();
    try {
      localStorage.setItem(STORAGE_KEY, now);
    } catch {
      // 存储不可用时忽略，不影响编辑
    }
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

  replace(doc: SlabDocument) {
    this.record();
    this.doc = clone(doc);
    this.selectedFeature = null;
    this.record();
  }

  reset() {
    this.replace(createDocument());
  }

  private restore(json: string) {
    this.last = json;
    this.doc = JSON.parse(json) as SlabDocument;
    if (this.selectedFeature && !this.doc.features.some((f) => f.id === this.selectedFeature)) {
      this.selectedFeature = null;
    }
    this.sync();
    try {
      localStorage.setItem(STORAGE_KEY, json);
    } catch {
      // 忽略
    }
  }

  private sync() {
    this.canUndo = this.past.length > 0;
    this.canRedo = this.future.length > 0;
  }
}
