// 사진 붙이기 칸과 크게 보기. 카메라로 찍기와 사진첩에서 고르기를 모두 허용한다(capture 속성을 쓰지 않음).
import { h, toast } from '../ui.js';
import { processImage, photoImg, PhotoError } from '../photos.js';

export const LIVE_TEXT_HINT = '라벨 글자는 사진을 길게 눌러 복사해 붙여 넣을 수 있어요(아이폰 라이브 텍스트, 갤럭시 구글 렌즈).';

// 파일 고르기 → 다시 그린 사진 { blob, w, h }
function filePicker(id, onPicked) {
  const input = h('input', { type: 'file', accept: 'image/*', id, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try { onPicked(await processImage(f)); } catch (e) {
      toast(e instanceof PhotoError ? e.message : '사진을 열 수 없어요. 다른 사진으로 해 주세요.');
      if (!(e instanceof PhotoError)) console.error(e);
    }
  });
  return input;
}

// 사진 한 자리: 사진이 있으면 작게 보이고 바꾸기·지우기, 없으면 붙이기 버튼
// rec: { blob, w, h } | null
export function photoSlot({ id, label, addLabel, rec, onChange, onOpen }) {
  const input = filePicker(`${id}-file`, (p) => onChange(p));
  const open = () => input.click();
  if (!rec) {
    return h('div', { class: 'photo-slot empty', id },
      input,
      h('button', { type: 'button', class: 'btn btn-secondary photo-add', id: `${id}-add`, onclick: open }, addLabel));
  }
  return h('div', { class: 'photo-slot', id },
    input,
    h('button', { type: 'button', class: 'photo-thumb-btn', 'aria-label': `${label} 크게 보기`, onclick: onOpen || (() => {}) },
      photoImg(rec, { class: 'photo-thumb', alt: label })),
    h('div', { class: 'photo-slot-side' },
      h('span', { class: 'photo-slot-label' }, label),
      h('button', { type: 'button', class: 'btn btn-ghost small-btn', id: `${id}-change`, onclick: open }, '바꾸기'),
      h('button', { type: 'button', class: 'btn btn-ghost small-btn', id: `${id}-remove`, onclick: () => onChange(null) }, '지우기')),
  );
}

// 크게 보기: 여러 장이면 앞뒤로 넘긴다. items: [{ rec, label }]
export function openViewer(items, start = 0) {
  let i = start;
  const img = h('div', { class: 'viewer-img' });
  const cap = h('p', { class: 'viewer-cap', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'btn btn-secondary', id: 'viewer-prev', onclick: (e) => { e.stopPropagation(); show(i - 1); } }, '‹ 앞');
  const next = h('button', { type: 'button', class: 'btn btn-secondary', id: 'viewer-next', onclick: (e) => { e.stopPropagation(); show(i + 1); } }, '뒤 ›');
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') show(i - 1); if (e.key === 'ArrowRight') show(i + 1); };
  const show = (n) => {
    i = (n + items.length) % items.length;
    img.replaceChildren(photoImg(items[i].rec, { alt: items[i].label }));
    cap.textContent = items.length > 1 ? `${items[i].label} (${i + 1}/${items.length})` : items[i].label;
  };
  const overlay = h('div', { class: 'photo-viewer', role: 'dialog', 'aria-label': '사진 크게 보기', id: 'photo-viewer' },
    img, cap,
    h('div', { class: 'viewer-actions' },
      items.length > 1 ? prev : null,
      h('button', { type: 'button', class: 'btn btn-primary', id: 'viewer-close', onclick: close }, '닫기'),
      items.length > 1 ? next : null),
  );
  // 옆으로 밀어 넘기기
  let x0 = null;
  overlay.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  overlay.addEventListener('touchend', (e) => {
    if (x0 === null || items.length < 2) return;
    const dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1));
  });
  document.addEventListener('keydown', onKey);
  show(i);
  document.body.append(overlay);
  return overlay;
}
