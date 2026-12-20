// 기록 전체를 파일로 내보내기와 되살리기
import { notes, meta } from './db.js';
import * as settings from './settings.js';
import { normalizeNote } from './note-model.js';
import { allPhotos, putPhotoRecord, getPhotoById } from './photos.js';

const KIND = 'easy-glass-backup';
// 보관 파일 형식. 1: v0.1.0 (기록은 3단계), 2: v0.2.0 (기록은 5단계), 3: v0.3.0~ (사진 photos 더함).
// 되살리기는 1·2·3을 모두 받는다. 형식 1 파일의 기록은 normalizeNote()가 5단계로 바꿔 넣는다.
// 대표 사진 고른 것(cover)은 받은 모임(meetings)에 들어 있다.
export const BACKUP_FORMAT = 3;

// 사진 Blob ↔ base64 글자
function blobToB64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: type || 'image/jpeg' });
}
const b64Len = (bytes) => Math.ceil(bytes / 3) * 4;

export function stamp() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}`;
}

// 보관 파일은 글자 파일(.txt)로 만든다. 휴대폰 공유 창이 가장 잘 받아 주는 형식이다.
// 파일 이름은 영문으로 한다(일부 브라우저는 한글 파일 이름을 버리고 'download'로 저장한다).
export function backupFilename() {
  return `easy-glass-backup-${stamp()}.txt`;
}

async function baseData() {
  return {
    kind: KIND,
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    nickname: settings.get('nickname'),
    notes: await notes.all(),
    meetings: (await meta.get('meetings')) || [],
    hostMeetings: (await meta.get('hostMeetings')) || [],
  };
}

// withPhotos: 라벨 사진과 모임 별도 사진까지 넣는다
export async function buildBackupText({ withPhotos = true } = {}) {
  const data = await baseData();
  data.photos = [];
  if (withPhotos) {
    for (const p of await allPhotos()) {
      data.photos.push({ id: p.id, owner: p.owner, slot: p.slot, w: p.w, h: p.h, type: p.blob.type || 'image/jpeg', createdAt: p.createdAt, data: await blobToB64(p.blob) });
    }
  }
  return JSON.stringify(data, null, 1);
}

export async function buildBackupBlob(opts) {
  return new Blob([await buildBackupText(opts)], { type: 'text/plain' });
}

// 내보내기 전 예상 크기(바이트): 사진 넣을 때와 뺄 때
export async function estimateBackup() {
  const plain = new Blob([JSON.stringify({ ...(await baseData()), photos: [] }, null, 1)]).size;
  const photos = await allPhotos();
  const extra = photos.reduce((a, p) => a + b64Len(p.blob.size) + 160, 0);
  return { withPhotos: plain + extra, withoutPhotos: plain, photoCount: photos.length };
}

export function sizeLabel(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

export async function markBackedUp() {
  await settings.set('lastBackupAt', Date.now());
}

// 보관하지 않은 기록 수 (마지막 보관 이후 새로 쓰거나 고친 것)
export async function unsavedCount() {
  const last = settings.get('lastBackupAt') || 0;
  const list = await notes.all();
  return list.filter((n) => (n.updatedAt || 0) > last).length;
}

// 모임 목록 합치기: 같은 모임은 더 최근 것을 남긴다
function mergeByKey(cur, incoming) {
  const map = new Map(cur.map((m) => [m.key, m]));
  for (const m of incoming) {
    if (!m || typeof m.key !== 'string' || !Array.isArray(m.glasses)) continue;
    const c = map.get(m.key);
    if (!c || (m.updatedAt || 0) > (c.updatedAt || 0)) map.set(m.key, m);
  }
  return [...map.values()];
}

// 파일 내용을 읽어 기록을 되살린다. 같은 기록이 이미 있으면 더 최근 것을 남긴다.
export async function restoreFromText(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('파일을 읽을 수 없어요. 이 앱에서 내보낸 파일인지 확인해 주세요.'); }
  if (!data || data.kind !== KIND || !Array.isArray(data.notes)) {
    throw new Error('이 앱에서 내보낸 파일이 아니에요.');
  }
  if (Number(data.format || 1) > BACKUP_FORMAT) {
    throw new Error('더 새 버전의 앱에서 내보낸 파일이에요. 설정 → 그 밖의 기능 → 새 버전 확인하기로 앱을 새로 바꾼 뒤 다시 해 주세요.');
  }
  let added = 0; let updated = 0; let same = 0;
  for (const raw of data.notes) {
    if (!raw || typeof raw.id !== 'string') continue;
    const n = normalizeNote(raw);
    const cur = await notes.get(n.id);
    if (!cur) { await notes.put(n); added++; }
    else if ((n.updatedAt || 0) > (cur.updatedAt || 0)) { await notes.put(n); updated++; }
    else same++;
  }
  if (Array.isArray(data.meetings)) await meta.set('meetings', mergeByKey((await meta.get('meetings')) || [], data.meetings));
  if (Array.isArray(data.hostMeetings)) await meta.set('hostMeetings', mergeByKey((await meta.get('hostMeetings')) || [], data.hostMeetings));
  // 사진: 없는 사진은 넣고, 같은 사진은 더 나중에 붙인 것을 남긴다
  let photos = 0;
  for (const p of Array.isArray(data.photos) ? data.photos : []) {
    if (!p || typeof p.id !== 'string' || typeof p.data !== 'string' || !/^(note|meeting):/.test(p.owner || '') || !['front', 'back', 'extra'].includes(p.slot)) continue;
    const cur = await getPhotoById(p.id);
    if (cur && (cur.createdAt || 0) >= (p.createdAt || 0)) continue;
    try {
      await putPhotoRecord({ id: p.id, owner: p.owner, slot: p.slot, w: p.w, h: p.h, type: p.type, createdAt: p.createdAt || Date.now(), blob: b64ToBlob(p.data, p.type) });
      photos++;
    } catch (e) { throw new Error(`기록은 되살렸지만 사진을 저장하지 못했어요(${photos}장까지 저장). 휴대폰 저장 공간을 확인해 주세요.`); }
  }
  if (data.nickname && !settings.get('nickname')) await settings.set('nickname', data.nickname);
  await meta.set('lastRestoreAt', Date.now());
  return { added, updated, same, photos };
}
