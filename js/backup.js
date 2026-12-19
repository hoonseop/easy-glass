// 기록 전체를 파일로 내보내기와 되살리기
import { notes, meta } from './db.js';
import * as settings from './settings.js';
import { normalizeNote } from './note-model.js';

const KIND = 'easy-glass-backup';
// 보관 파일 형식. 1: v0.1.0 (기록은 3단계), 2: v0.2.0~ (기록은 5단계). 되살리기는 1과 2를 모두 받는다.
// 형식 1 파일의 기록은 normalizeNote()가 5단계로 바꿔 넣는다.
export const BACKUP_FORMAT = 2;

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

export async function buildBackupText() {
  const data = {
    kind: KIND,
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    nickname: settings.get('nickname'),
    notes: await notes.all(),
    meetings: (await meta.get('meetings')) || [],
    hostMeetings: (await meta.get('hostMeetings')) || [],
  };
  return JSON.stringify(data, null, 1);
}

export async function buildBackupBlob() {
  return new Blob([await buildBackupText()], { type: 'text/plain' });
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
  if (data.nickname && !settings.get('nickname')) await settings.set('nickname', data.nickname);
  await meta.set('lastRestoreAt', Date.now());
  return { added, updated, same };
}
