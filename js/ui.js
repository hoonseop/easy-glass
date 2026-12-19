// 화면을 만드는 작은 도구들

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function mount(...children) {
  const app = document.getElementById('app');
  app.replaceChildren(...children.flat());
  window.scrollTo(0, 0);
  const first = app.querySelector('h1');
  if (first) { first.setAttribute('tabindex', '-1'); first.focus({ preventScroll: true }); }
}

export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

// 위쪽 제목 줄 (뒤로 버튼 포함)
export function topbar(title, backHash) {
  return h('header', { class: 'topbar' },
    backHash ? h('button', { class: 'back', type: 'button', 'aria-label': '뒤로', onclick: () => go(backHash) }, '‹ 뒤로') : h('span'),
    h('span', { class: 'topbar-title' }, title),
    h('a', { class: 'home-link', href: '#/', 'aria-label': '처음 화면' }, '처음'),
  );
}

// '이게 뭐예요?' 버튼과 펼쳐지는 설명
export function helpButton(text) {
  const box = h('p', { class: 'help-text', hidden: true }, text);
  const btn = h('button', {
    class: 'help-btn', type: 'button', 'aria-expanded': 'false',
    onclick: () => {
      box.hidden = !box.hidden;
      btn.setAttribute('aria-expanded', String(!box.hidden));
    },
  }, '이게 뭐예요?');
  return [btn, box];
}

// 선택지 버튼 묶음 (하나만 고르기)
// clearable: 고른 것을 한 번 더 누르면 지운다(모든 기록 항목은 선택이라 기록 화면에서 쓴다)
export function choiceGroup(options, current, onPick, { swatches = null, label = '', clearable = false, small = false } = {}) {
  const wrap = h('div', { class: small ? 'chips' : 'choices', role: 'radiogroup', 'aria-label': label });
  options.forEach((opt, i) => {
    const value = typeof opt === 'object' ? opt.id : i;
    const text = typeof opt === 'object' ? opt.label : opt;
    const sw = typeof opt === 'object' && opt.swatch ? opt.swatch : (swatches ? swatches[i] : null);
    const cls = small ? 'chip' : 'choice';
    const b = h('button', {
      class: cls + (current === value ? ' selected' : ''),
      type: 'button', role: 'radio', 'aria-checked': String(current === value),
      onclick: () => {
        const wasOn = b.getAttribute('aria-checked') === 'true';
        wrap.querySelectorAll('[role=radio]').forEach((x) => { x.classList.remove('selected'); x.setAttribute('aria-checked', 'false'); });
        if (clearable && wasOn) { onPick(null); return; }
        b.classList.add('selected'); b.setAttribute('aria-checked', 'true');
        onPick(value);
      },
    }, sw ? h('span', { class: 'swatch', style: { background: sw } }) : null, h('span', {}, text));
    wrap.append(b);
  });
  return wrap;
}

export function stars(n) {
  return '★'.repeat(n || 0) + '☆'.repeat(5 - (n || 0));
}

export function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3000);
}

export function today() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function formatDate(s) {
  if (!s) return '';
  const [y, m, d] = s.split('-');
  return `${y}년 ${Number(m)}월 ${Number(d)}일`;
}

// 데이터 파일 불러오기 (오프라인일 때는 저장해 둔 사본에서 나온다)
const cache = {};
export async function loadData(name) {
  if (!cache[name]) {
    cache[name] = fetch(`./data/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(name);
      return r.json();
    });
  }
  return cache[name];
}
