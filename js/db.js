// 기기 안 저장소(IndexedDB). 서버로 보내는 것은 없다.
import { normalizeNote, NOTE_FORMAT, isOldFormat } from './note-model.js';

// 같은 주소(hoonseop.github.io)의 다른 앱과 겹치지 않도록 이름 앞에 easy-glass를 붙인다.
export const DB_NAME = 'easy-glass';
// 2 (v0.3.0): 사진 저장소(photos)를 더했다. 기록·모임 저장소는 그대로라 0.2.0 자료가 그대로 읽힌다.
const DB_VERSION = 2;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' });
        s.createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('photos')) {
        // id = '<주인>:<자리>'  주인: 'note:<기록 id>' | 'meeting:<모임 열쇠>'  자리: front | back | extra
        const s = db.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('owner', 'owner');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

export const notes = {
  // 옛 형식 기록도 새 칸이 빈 채로 읽힌다(저장된 원본은 다시 저장할 때까지 그대로).
  all: () => tx('notes', 'readonly', (s) => s.getAll()).then((list) => (list || []).map(normalizeNote)),
  get: (id) => tx('notes', 'readonly', (s) => s.get(id)).then((n) => (n ? normalizeNote(n) : n)),
  put: (note) => tx('notes', 'readwrite', (s) => s.put({ ...note, v: NOTE_FORMAT })),
  remove: (id) => tx('notes', 'readwrite', (s) => s.delete(id)),
  count: () => tx('notes', 'readonly', (s) => s.count()),
};

export const meta = {
  get: (key) => tx('meta', 'readonly', (s) => s.get(key)).then((r) => (r ? r.value : undefined)),
  set: (key, value) => tx('meta', 'readwrite', (s) => s.put({ key, value })),
  remove: (key) => tx('meta', 'readwrite', (s) => s.delete(key)),
};

// 브라우저가 공간이 부족할 때 마음대로 지우지 않도록 요청한다.
export async function requestPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* 지원하지 않으면 무시 */ }
  return false;
}

// 앱을 열 때 한 번: 형식 1(v0.1.0, 3단계) 기록과 쓰다 만 기록을 5단계로 바꿔 저장한다.
// 바꾼 기록은 형식 2가 되므로 다시 바뀌지 않는다. 고친 시각(updatedAt)은 그대로 둔다.
export async function migrateNotes() {
  const raw = (await tx('notes', 'readonly', (s) => s.getAll())) || [];
  let changed = 0;
  for (const r of raw) {
    if (!isOldFormat(r)) continue;
    await notes.put(normalizeNote(r));
    changed++;
  }
  const draft = await meta.get('draft');
  if (draft && isOldFormat(draft)) await meta.set('draft', normalizeNote(draft));
  return changed;
}
