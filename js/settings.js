// 앱 설정(별칭, 글자 크기 등). 모두 기기 안에만 저장한다.
import { meta } from './db.js';
import { LABEL_FIELDS, normalizeRecent } from './note-model.js';

const DEFAULTS = {
  nickname: '',
  fontSize: 'normal',      // normal | large | xlarge
  shareNickname: true,     // 공유 이미지에 닉네임 넣기
  welcomeDone: false,
  homeGuideDismissedAt: 0, // 아이폰 첫 기록 전 권유에서 '나중에' 누른 시각
  lastBackupAt: 0,
  recentNames: [], // { name, 라벨 정보 }
};

const state = { ...DEFAULTS };

export async function loadSettings() {
  const saved = await meta.get('settings');
  Object.assign(state, DEFAULTS, saved || {});
  applyFontSize();
  return state;
}

export function get(key) { return state[key]; }

export async function set(key, value) {
  state[key] = value;
  await meta.set('settings', { ...state });
  if (key === 'fontSize') applyFontSize();
}

export function snapshot() { return { ...state }; }

export function applyFontSize() {
  document.documentElement.dataset.font = state.fontSize;
}

// 최근에 쓴 와인 (이름과 그때 적은 라벨 정보)
export function recentWines() {
  return (state.recentNames || []).map(normalizeRecent).filter(Boolean);
}

export async function rememberWine(note) {
  const name = (note.name || '').trim();
  if (!name) return;
  const item = { name };
  for (const k of LABEL_FIELDS) item[k] = note[k];
  const list = [item, ...recentWines().filter((x) => x.name !== name)].slice(0, 8);
  await set('recentNames', list);
}
