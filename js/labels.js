// 화면에 보이는 선택지 이름. 기록에는 id와 단계 번호(0부터)가 저장된다.

// 단계 척도 칸 이름(옛 3단계 기록을 5단계로 바꿀 때 쓴다)
export const LEVEL_KEYS = ['depth', 'noseIntensity', 'sweetness', 'acidity', 'tannin', 'alcohol', 'body', 'finish'];

export const COLORS = [
  { id: 'sparkling', label: '스파클링', swatch: '#f3e7a6' },
  { id: 'white', label: '화이트', swatch: '#f1e08a' },
  { id: 'rose', label: '로제', swatch: '#f4a7b0' },
  { id: 'red', label: '레드', swatch: '#8e1b33' },
  { id: 'sweet', label: '스위트', swatch: '#d99a2b' },
];

// 단계 척도는 모두 5단계(v0.2.0~). 기록에는 0~4가 저장된다.
export const DEPTHS = ['아주 옅음', '옅음', '중간', '진함', '아주 진함'];

const WHITE_HUES = [
  { id: 'lemon', label: '레몬색', swatch: '#f4ec9a' },
  { id: 'gold', label: '금색', swatch: '#e7c24a' },
  { id: 'amber', label: '호박색', swatch: '#c98a26' },
];
const RED_HUES = [
  { id: 'purple', label: '보라', swatch: '#5a1846' },
  { id: 'ruby', label: '루비', swatch: '#9b1030' },
  { id: 'garnet', label: '석류색', swatch: '#8a2a2a' },
  { id: 'tawny', label: '적갈색', swatch: '#8a4a26' },
];
const ROSE_HUES = [
  { id: 'pink', label: '분홍', swatch: '#f7a8bd' },
  { id: 'salmon', label: '연어색', swatch: '#f4a183' },
  { id: 'orange', label: '주황', swatch: '#e98a4a' },
];

export function huesFor(color) {
  switch (color) {
    case 'red': return RED_HUES;
    case 'rose': return ROSE_HUES;
    case 'sweet': return [...WHITE_HUES, RED_HUES[3]];
    default: return WHITE_HUES; // 화이트, 스파클링
  }
}

export const ALL_HUES = [...WHITE_HUES, ...RED_HUES, ...ROSE_HUES];

export const NOSE_INTENSITY = ['아주 약함', '약함', '중간', '강함', '아주 강함'];

// 맛 여섯 척도
// ask: 기록 화면에서 권하는 말투로 묻는 문장
export const SCALES = [
  { id: 'sweetness', label: '당도', ask: '단맛이 느껴지나요?', options: ['드라이', '살짝 단맛', '중간 단맛', '단맛', '아주 달콤'] },
  { id: 'acidity', label: '산도', ask: '입에 침이 고이나요? 느껴지는 만큼 골라 보세요.', options: ['낮음', '약간 낮음', '중간', '약간 높음', '높음'] },
  { id: 'tannin', label: '타닌', ask: '잇몸이 마르고 떫은 느낌이 있나요?', options: ['거의 없음', '약간 떫음', '중간', '꽤 떫음', '아주 떫음'] },
  { id: 'alcohol', label: '알코올', ask: '삼킨 뒤 목이 따뜻해지나요?', options: ['낮음', '약간 낮음', '중간', '약간 높음', '높음'] },
  { id: 'body', label: '바디', ask: '입 안에서 가볍게, 혹은 묵직하게 느껴지나요?', options: ['아주 가벼움', '가벼움', '중간', '묵직함', '아주 묵직함'] },
  { id: 'finish', label: '여운', ask: '삼킨 뒤 맛이 얼마나 남아 있나요?', options: ['아주 짧음', '짧음', '중간', '김', '아주 김'] },
];

// 타닌(떫은맛): 화이트·스파클링·로제는 숨긴다. 나머지는 느껴질 때만 고르면 된다(모든 항목이 선택).
export function tanninMode(color) {
  if (color === 'white' || color === 'sparkling' || color === 'rose') return 'hidden';
  return 'shown';
}

export function colorLabel(id) {
  return COLORS.find((c) => c.id === id)?.label ?? '';
}

export function hueLabel(id) {
  return ALL_HUES.find((h) => h.id === id)?.label ?? '';
}
