// 처음 열었을 때: 별칭 하나만 받고 바로 시작
import { h, mount, go } from '../ui.js';
import * as settings from '../settings.js';

export function welcomeView() {
  const input = h('input', {
    id: 'nickname', class: 'input', type: 'text', maxlength: '12', autocomplete: 'off',
    placeholder: '예: 포도알', value: settings.get('nickname') || '',
  });
  const err = h('p', { class: 'error', hidden: true }, '별칭을 한 글자 이상 적어 주세요.');
  const next = async () => {
    const v = input.value.trim();
    if (!v) { err.hidden = false; input.focus(); return; }
    await settings.set('nickname', v);
    await settings.set('welcomeDone', true);
    go('#/');
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') next(); });
  mount(h('main', { class: 'page' },
    h('h1', {}, '편안하게 와인 한 잔'),
    h('p', { class: 'lead' }, '마신 와인을 가볍게 남겨 두는 기록장이에요. 별점 하나만 남겨도 충분해요.'),
    h('label', { for: 'nickname', class: 'field-label' }, '어떻게 불러 드릴까요? (별칭)'),
    input,
    err,
    h('p', { class: 'muted small' }, '실명 대신 별칭을 써 주세요. 가입은 없고, 기록은 이 휴대폰 안에만 있어요.'),
    h('div', { class: 'bottom-actions' },
      h('button', { type: 'button', class: 'btn btn-primary btn-xl', onclick: next }, '시작하기'),
      h('a', { class: 'btn btn-ghost', href: '#/restore' }, '내보낸 기록 파일이 있어요'),
    ),
  ));
}
