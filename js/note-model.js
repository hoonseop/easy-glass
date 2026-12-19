// 기록 한 건의 구조와 형식 버전. 모든 칸은 선택이다(아무것도 안 적어도 저장된다).
// 형식 1 (v0.1.0): 별점, 소감, 와인 이름·종류, 빈티지·생산자·산지(글자), 품종(여러 개, 자유 입력),
//   외관·향·맛(3단계: 0·1·2), 음식 메모. 모임 잔에서 쓰면 meetingKey와 glass가 붙는다.
// 형식 2 (v0.2.0~): 외관·향·맛이 5단계(0~4). '마음에 든 잔'(fav)이 생김.
//   형식 1 기록은 읽을 때 낮음 1·중간 3·높음 5(저장 값 0·2·4)로 바꾼다. 앱을 열 때 한 번 바꿔 저장하고,
//   내보내기 파일에 든 형식 1 기록도 되살릴 때 같은 방법으로 바꾼다.

import { LEVEL_KEYS } from './labels.js';

export const NOTE_FORMAT = 2;

// 라벨 정보 칸 (최근 이름을 고를 때 함께 채우는 칸, 모임 잔에서 받아 오는 칸)
export const LABEL_FIELDS = ['vintage', 'producer', 'region', 'grapes'];

// 자주 쓰는 품종: 눌러서 넣는 추천 칩(고정 목록이 아니며, 아무 이름이나 직접 적을 수 있다)
export const GRAPE_SUGGESTIONS = [
  '카베르네 소비뇽', '메를로', '피노 누아', '시라/쉬라즈', '그르나슈', '산지오베제',
  '템프라니요', '말벡', '샤르도네', '소비뇽 블랑', '리슬링', '모스카토',
];

export function emptyLabel() {
  return { vintage: '', producer: '', region: '', grapes: [] };
}

export function emptyNote() {
  return {
    id: null, name: '', color: null, date: '', rating: 0, comment: '',
    depth: null, hue: null, noseIntensity: null, aromas: [], aromaCustom: [],
    sweetness: null, acidity: null, tannin: null, alcohol: null, body: null, finish: null,
    food: '', fav: false,
    ...emptyLabel(),
    v: NOTE_FORMAT,
  };
}

const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const level = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);

export function cleanGrapes(list) {
  const out = [];
  for (const g of Array.isArray(list) ? list : []) {
    const t = typeof g === 'string' ? g.trim().slice(0, 30) : '';
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 8);
}

// 형식 1(3단계) 값을 5단계로: 0→0(낮음 1), 1→2(중간 3), 2→4(높음 5)
export function upgradeLevels(raw) {
  const n = { ...raw };
  for (const k of LEVEL_KEYS) if (Number.isInteger(n[k]) && n[k] >= 0 && n[k] <= 2) n[k] *= 2;
  return n;
}
export const isOldFormat = (raw) => !(Number(raw && raw.v) >= 2);

export function normalizeNote(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const src = isOldFormat(raw) ? upgradeLevels(raw) : raw;
  const n = { ...emptyNote(), ...src };
  n.name = str(n.name, 60);
  n.comment = str(n.comment, 100);
  n.food = str(n.food, 200);
  n.vintage = normalizeVintage(n.vintage);
  n.producer = str(n.producer, 60);
  n.region = str(n.region, 40);
  n.grapes = cleanGrapes(n.grapes);
  n.rating = level(n.rating, 5) || 0;
  for (const k of LEVEL_KEYS) n[k] = level(n[k], 4);
  n.fav = n.fav === true;
  if (!Array.isArray(n.aromas)) n.aromas = [];
  if (!Array.isArray(n.aromaCustom)) n.aromaCustom = [];
  n.v = NOTE_FORMAT;
  return n;
}

// 빈티지: 숫자 4자리 또는 NV. 그 밖의 값은 비운다.
export function normalizeVintage(v) {
  const s = String(v ?? '').trim();
  if (/^nv$/i.test(s)) return 'NV';
  return /^\d{4}$/.test(s) ? s : '';
}

// 입력 확인: 비어 있거나, NV이거나, 1900년부터 내년까지의 네 자리 숫자
export function vintageError(v) {
  const s = String(v ?? '').trim();
  if (!s || /^nv$/i.test(s)) return '';
  if (!/^\d{4}$/.test(s)) return '빈티지는 숫자 4자리(예: 2019)로 적거나 NV를 눌러 주세요.';
  const y = Number(s);
  if (y < 1900 || y > new Date().getFullYear() + 1) return '빈티지 연도를 한 번 더 봐 주세요.';
  return '';
}

// 기록 보기·카드에 쓰는 라벨 정보 한 줄. 값이 있는 것만 잇는다.
export function labelParts(n) {
  return [n.vintage, n.producer, n.region, (n.grapes || []).join(', ')].filter(Boolean);
}

export function hasLabel(n) {
  return !!(n.vintage || n.producer || n.region || (n.grapes && n.grapes.length));
}

// 최근에 쓴 와인: 이름과 그때 적은 라벨 정보
export function normalizeRecent(item) {
  if (!item || typeof item.name !== 'string') return null;
  const n = normalizeNote(item);
  const out = { name: item.name };
  for (const k of LABEL_FIELDS) out[k] = n[k];
  return out;
}
