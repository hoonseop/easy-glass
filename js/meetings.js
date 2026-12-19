// 모임 정보 저장(휴대폰 안). 참석자: 받은 모임. 주최자: 내가 만든 모임(주최자 휴대폰에만).
import { meta, notes } from './db.js';
import { normalizeNote } from './note-model.js';
import { CodeError } from './codec.js';

const KEY = 'meetings';
const HOST_KEY = 'hostMeetings';

export const glassName = (m, i) => `잔 ${i + 1}`;

// ---------- 참석자 ----------
export async function listMeetings() {
  return (await meta.get(KEY)) || [];
}
export async function getMeeting(key) {
  return (await listMeetings()).find((m) => m.key === key) || null;
}
export async function saveMeeting(m) {
  const list = (await listMeetings()).filter((x) => x.key !== m.key);
  await meta.set(KEY, [{ ...m, updatedAt: Date.now() }, ...list].slice(0, 30));
}

// 가장 최근에 받은 모임(새 기록 쓰기에서 잔을 고를 때). 이틀 안에 받은 것만.
export async function recentMeeting() {
  const list = await listMeetings();
  const two = 2 * 24 * 3600 * 1000;
  return list.filter((m) => Date.now() - (m.receivedAt || 0) < two)
    .sort((a, b) => (b.receivedAt || 0) - (a.receivedAt || 0))[0] || null;
}

export async function meetingNotes(key) {
  return (await notes.all()).filter((n) => n.meetingKey === key);
}

// 잔마다 가장 최근에 고친 기록
export function notesByGlass(m, list) {
  return m.glasses.map((_, i) => list.filter((n) => n.glass === i).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null);
}

// 받은 코드 적용. 돌려주는 값: { meeting, what }
export async function applyDecoded(dec) {
  if (dec.kind === 'list') return applyList(dec.meeting);
  if (dec.kind === 'reveal') return applyReveal(dec.reveal);
  throw new CodeError('코드를 읽을 수 없어요.');
}

async function applyList(incoming) {
  const cur = await getMeeting(incoming.key);
  let m;
  if (cur && cur.glasses.length === incoming.glasses.length) {
    // 같은 모임을 다시 받음: 이미 공개된 잔 정보는 지키고 나머지는 새로 받은 것으로
    m = { ...cur, label: incoming.label || cur.label, date: incoming.date || cur.date, theme: incoming.theme || '', intro: incoming.intro || '' };
    m.glasses = cur.glasses.map((g, i) => (g.revealed ? g : { ...g, ...incoming.glasses[i] }));
  } else {
    m = { ...incoming, receivedAt: Date.now() };
  }
  await saveMeeting(m);
  return { meeting: m, what: 'list' };
}

async function applyReveal(r) {
  const m = await getMeeting(r.key);
  if (!m) throw new CodeError('이 코드에 맞는 모임이 이 휴대폰에 없어요. 먼저 "모임 받기"로 모임을 받아 주세요.');
  const list = await meetingNotes(m.key);
  // 와인 이름과 라벨 정보: 모임 목록에도, 그 잔에 쓴 기록에도 채운다
  for (const [idx, w] of Object.entries(r.wines || {})) {
    const i = Number(idx);
    if (!m.glasses[i]) continue;
    m.glasses[i] = { ...m.glasses[i], ...w, revealed: true };
    for (const n of list.filter((x) => x.glass === i)) {
      await notes.put(normalizeNote({ ...n, name: w.name || n.name, revealed: true, pendingName: false, updatedAt: Date.now() }));
    }
  }
  m.revealedAt = Date.now();
  await saveMeeting(m);
  return { meeting: m, what: 'names' };
}

// ---------- 주최자 ----------
export async function hostList() {
  return (await meta.get(HOST_KEY)) || [];
}
export async function hostGet(key) {
  return (await hostList()).find((m) => m.key === key) || null;
}
export async function hostSave(m) {
  const list = (await hostList()).filter((x) => x.key !== m.key);
  await meta.set(HOST_KEY, [{ ...m, updatedAt: Date.now() }, ...list]);
}
export async function hostRemove(key) {
  await meta.set(HOST_KEY, (await hostList()).filter((x) => x.key !== key));
}
export function newKey(existing = []) {
  for (;;) {
    const k = String(1000 + Math.floor(Math.random() * 9000));
    if (!existing.includes(k)) return k;
  }
}
