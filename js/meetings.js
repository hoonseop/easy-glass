// 모임 정보 저장(휴대폰 안). 참석자: 받은 모임. 주최자: 내가 만든 모임(주최자 휴대폰에만).
import { meta, notes } from './db.js';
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

// 공개: 받은 모임의 잔 정보에만 채운다. 참석자가 쓴 기록은 지우지도 고치지도 않는다.
// 일부 잔만 먼저 공개해도 되고, 나중에 받은 공개 코드는 그 잔들만 더 채운다.
async function applyReveal(r) {
  const m = await getMeeting(r.key);
  if (!m) throw new CodeError('이 코드에 맞는 모임이 이 휴대폰에 없어요. 먼저 "모임 받기"로 모임을 받아 주세요.');
  const done = [];
  for (const [idx, w] of Object.entries(r.wines || {})) {
    const i = Number(idx);
    if (!m.glasses[i] || !m.glasses[i].hidden) continue;
    m.glasses[i] = { ...m.glasses[i], ...w, revealed: true };
    done.push(i);
  }
  m.revealedAt = Date.now();
  await saveMeeting(m);
  return { meeting: m, what: 'names', glasses: done };
}

// 기록 한 장을 화면에 보일 때: 나중에 공개하는 잔이면 공개 전후로 제목과 실제 와인을 정한다.
// 기록 자체(n)는 그대로 두고 보여 주기만 바꾼다.
const PENDING_NAME = /^잔 \d+ \(나중에 공개\)$/;
export function wineView(n, m) {
  const g = m && Number.isInteger(n.glass) ? m.glasses[n.glass] : null;
  if (!g || !g.hidden) return { title: n.name || '', blind: false, actual: null };
  const label = glassName(m, n.glass);
  if (g.revealed) {
    const guessName = n.name && !PENDING_NAME.test(n.name) && n.name !== g.name ? n.name : '';
    return { title: g.name || guessName || label, blind: true, actual: g, glassLabel: label };
  }
  return { title: `${label} (나중에 공개)`, blind: true, actual: null, glassLabel: label };
}

// 모임 열쇠 → 모임 (목록 화면에서 한 번에 찾기)
export async function meetingMap() {
  const map = {};
  for (const m of await listMeetings()) map[m.key] = m;
  return map;
}

// 오늘의 한 잔: ♥ 고른 잔, 없으면 별점이 가장 높은 잔(같으면 앞 잔)
export function favoriteIndex(byGlass) {
  const fav = byGlass.findIndex((n) => n && n.fav);
  if (fav >= 0) return fav;
  let best = -1;
  byGlass.forEach((n, i) => { if (n && n.rating && (best < 0 || n.rating > byGlass[best].rating)) best = i; });
  return best;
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
