// 주최자 화면: 모임 만들기, 잔 목록, 보내기(QR·코드). 비밀번호는 없다.
// 만든 목록은 주최자 휴대폰에만 저장된다. 저장소에는 아무것도 들어가지 않는다.
import { h, mount, go, topbar, toast, choiceGroup, formatDate, today } from '../ui.js';
import { COLORS, colorLabel } from '../labels.js';
import { GRAPE_SUGGESTIONS, cleanGrapes, vintageError, normalizeVintage } from '../note-model.js';
import { hostList, hostGet, hostSave, hostRemove, newKey, glassName } from '../meetings.js';
import { encodeList, encodeReveal, toLongCode, THEME_MAX, INTRO_MAX } from '../codec.js';
import { qrCanvas, fitsQr } from '../qr.js';
import { shareButtons } from '../share.js';
import { stamp } from '../backup.js';
import { copyText } from '../feedback.js';

export const MAX_GLASSES = 12;

function blankGlass() {
  return { color: null, name: '', vintage: '', producer: '', region: '', grapes: [], hidden: false };
}

// ---------- 내가 만든 모임 목록 ----------
export async function hostView() {
  const list = await hostList();
  mount(topbar('모임 만들기', '#/'), h('main', { class: 'page' },
    h('h1', {}, '모임 만들기'),
    h('p', { class: 'lead' }, '그날 마실 와인 목록을 만들어 QR이나 코드로 보내요.'),
    h('p', { class: 'muted small' }, '만든 목록은 이 휴대폰에만 저장돼요.'),
    h('button', {
      type: 'button', class: 'btn btn-primary btn-xl', id: 'new-meeting',
      onclick: async () => {
        const m = { key: newKey(list.map((x) => x.key)), label: '', date: today(), glasses: [] };
        await hostSave(m);
        go(`#/host/m/${m.key}`);
      },
    }, '＋ 새 모임 만들기'),
    list.length ? h('ul', { class: 'note-list' }, list.map((m) => h('li', {}, h('a', { class: 'note-item', href: `#/host/m/${m.key}` },
      h('span', { class: 'note-main' },
        h('span', { class: 'note-name' }, m.label || '(이름 없음)'),
        h('span', { class: 'note-sub' }, `${formatDate(m.date)} · ${m.glasses.length}잔`)))))) : h('p', { class: 'empty' }, '아직 만든 모임이 없어요.'),
  ));
}

// ---------- 모임 편집 ----------
export async function hostMeetingView(key) {
  const m = await hostGet(key);
  if (!m) { go('#/host'); return; }
  const save = () => hostSave(m);
  const redraw = async () => { await save(); hostMeetingView(key); };

  const nameIn = h('input', { class: 'input', type: 'text', id: 'm-label', maxlength: '30', value: m.label, placeholder: '예: 겨울 레드 모임' });
  nameIn.addEventListener('change', () => { m.label = nameIn.value.trim(); save(); });
  const dateIn = h('input', { class: 'input', type: 'date', id: 'm-date', value: m.date });
  dateIn.addEventListener('change', () => { m.date = dateIn.value; save(); });
  const themeIn = h('input', { class: 'input', type: 'text', id: 'm-theme', maxlength: String(THEME_MAX), value: m.theme || '', placeholder: '예: 겨울밤, 구대륙과 신대륙' });
  themeIn.addEventListener('change', () => { m.theme = themeIn.value.trim(); save(); });
  const introIn = h('textarea', { class: 'input', id: 'm-intro', rows: '3', maxlength: String(INTRO_MAX), placeholder: '예: 가볍게 시작해서 묵직하게 마쳐요. 좋아하는 치즈가 있으면 가져오셔도 좋아요.' });
  introIn.value = m.intro || '';
  const left = h('p', { class: 'muted small', id: 'm-intro-left', 'aria-live': 'polite' });
  const showLeft = () => { left.textContent = `${INTRO_MAX - introIn.value.length}자 남았어요`; };
  showLeft();
  introIn.addEventListener('input', showLeft);
  introIn.addEventListener('change', () => { m.intro = introIn.value.trim(); save(); });

  const glassItems = h('ol', { class: 'glass-list host-glasses' }, m.glasses.map((g, i) => {
    const bits = [colorLabel(g.color), g.name, g.hidden ? '나중에 공개' : ''].filter(Boolean);
    return h('li', { class: 'glass-item' },
      h('span', { class: 'dot', 'data-color': g.color }),
      h('span', { class: 'glass-main' }, h('span', { class: 'glass-title' }, glassName(m, i)), h('span', { class: 'note-sub' }, bits.join(' · ') || '아직 비어 있어요')),
      h('span', { class: 'row-actions' },
        h('a', { class: 'btn btn-secondary small-btn', href: `#/host/glass/${key}/${i}` }, '고치기'),
        i > 0 ? h('button', { type: 'button', class: 'btn btn-ghost small-btn', 'aria-label': `${glassName(m, i)} 위로`, onclick: () => { [m.glasses[i - 1], m.glasses[i]] = [m.glasses[i], m.glasses[i - 1]]; redraw(); } }, '▲') : null,
        h('button', { type: 'button', class: 'btn btn-ghost small-btn', 'aria-label': `${glassName(m, i)} 지우기`, onclick: () => { if (confirm(`${glassName(m, i)}을 지울까요?`)) { m.glasses.splice(i, 1); redraw(); } } }, '✕'),
      ));
  }));

  mount(topbar('모임 만들기', '#/host'), h('main', { class: 'page' },
    h('h1', {}, m.label || '새 모임'),
    h('section', { class: 'set-block' },
      h('label', { class: 'field-label', for: 'm-label' }, '모임 이름'), nameIn,
      h('label', { class: 'field-label', for: 'm-date' }, '날짜'), dateIn,
      h('label', { class: 'field-label', for: 'm-theme' }, '테마 (한 줄)'), themeIn,
      h('label', { class: 'field-label', for: 'm-intro' }, '모임 소개'), introIn, left,
      h('p', { class: 'muted small' }, `소개는 ${INTRO_MAX}자까지 쓸 수 있어요. 잔이 많거나 이름이 길어 QR 한 장에 다 들어가지 않으면 코드로 보내도록 알려 드려요.`),
    ),
    h('section', { class: 'set-block' },
      h('h2', {}, `와인 목록 (${m.glasses.length}잔)`),
      glassItems,
      m.glasses.length < MAX_GLASSES ? h('button', {
        type: 'button', class: 'btn btn-secondary', id: 'add-glass',
        onclick: async () => { m.glasses.push(blankGlass()); await save(); go(`#/host/glass/${key}/${m.glasses.length - 1}`); },
      }, '＋ 잔 추가') : null,
    ),
    h('a', { class: 'btn btn-primary btn-xl', id: 'go-share', href: `#/host/share/${key}` }, 'QR·코드로 보내기'),
    h('button', {
      type: 'button', class: 'btn btn-danger',
      onclick: async () => { if (!confirm('이 모임을 지울까요? 만든 목록이 이 휴대폰에서 사라져요.')) return; await hostRemove(key); go('#/host'); },
    }, '이 모임 지우기'),
  ));
}

// ---------- 잔 편집 ----------
export async function hostGlassView(key, idx) {
  const m = await hostGet(key);
  const i = Number(idx);
  if (!m || !m.glasses[i]) { go(`#/host/m/${key}`); return; }
  const g = { ...blankGlass(), ...m.glasses[i] };
  m.glasses[i] = g;
  const save = () => hostSave(m);
  const err = h('p', { class: 'error', role: 'alert', hidden: true });

  const text = (id, label, field, opts = {}) => {
    const el = h('input', { class: 'input', type: 'text', id, maxlength: opts.max || '60', value: g[field] || '', placeholder: opts.ph || '', autocomplete: 'off' });
    el.addEventListener('change', () => { g[field] = el.value.trim(); save(); });
    return [h('label', { class: 'field-label', for: id }, label), el];
  };

  const picked = h('div', { class: 'chips' });
  const drawGrapes = () => picked.replaceChildren(
    ...g.grapes.map((x) => h('button', { type: 'button', class: 'chip selected', 'aria-label': `${x} 빼기`, onclick: () => { g.grapes = g.grapes.filter((y) => y !== x); save(); drawGrapes(); } }, x, ' ✕')),
    ...GRAPE_SUGGESTIONS.filter((x) => !g.grapes.includes(x)).map((x) => h('button', { type: 'button', class: 'chip', onclick: () => { g.grapes = cleanGrapes([...g.grapes, x]); save(); drawGrapes(); } }, x)),
  );
  drawGrapes();
  const customGrape = h('input', { class: 'input', type: 'text', id: 'g-grape-custom', maxlength: '30', placeholder: '예: 가메' });
  const addGrape = () => { g.grapes = cleanGrapes([...g.grapes, customGrape.value]); customGrape.value = ''; save(); drawGrapes(); };

  const hiddenBox = h('input', { type: 'checkbox', class: 'switch', id: 'g-hidden', checked: g.hidden || null });
  hiddenBox.addEventListener('change', () => { g.hidden = hiddenBox.checked; save(); });

  const done = h('button', {
    type: 'button', class: 'btn btn-primary btn-xl', id: 'glass-done',
    onclick: async () => {
      const ve = vintageError(g.vintage);
      if (ve) { err.textContent = ve; err.hidden = false; return; }
      g.vintage = normalizeVintage(g.vintage);
      await save();
      go(`#/host/m/${key}`);
    },
  }, '저장하고 목록으로');

  mount(topbar(glassName(m, i), `#/host/m/${key}`), h('main', { class: 'page' },
    h('h1', {}, `${glassName(m, i)} 와인`),
    h('p', { class: 'field-label' }, '종류'),
    choiceGroup(COLORS, g.color, (v) => { g.color = v; save(); }, { label: '종류', clearable: true, small: true }),
    text('g-name', '와인 이름', 'name', { ph: '라벨에 적힌 이름' }),
    text('g-vintage', '빈티지 (숫자 4자리 또는 NV)', 'vintage', { max: '4' }),
    text('g-producer', '생산자', 'producer'),
    text('g-region', '산지', 'region', { max: '40', ph: '예: 프랑스 보르도' }),
    h('p', { class: 'field-label' }, '품종'), picked,
    h('div', { class: 'inline-form' }, customGrape, h('button', { type: 'button', class: 'btn btn-secondary', onclick: addGrape }, '넣기')),
    h('label', { class: 'switch-row', for: 'g-hidden' }, hiddenBox, h('span', {}, '나중에 공개 (처음에는 "잔 번호 (나중에 공개)"로만 보여요)')),
    err,
    done,
  ));
}

// ---------- 보내기: QR과 코드 ----------
const SHARE_INTRO = '와인 한 잔 앱 → 모임 받기 → 코드 넣기에 이 글 전체를 붙여 넣어 주세요.\n';

function codeBox(id, payload, label) {
  const text = SHARE_INTRO + toLongCode(payload);
  const ta = h('textarea', { class: 'input code-box', id, rows: '3', readonly: true });
  ta.value = text;
  return h('div', { class: 'long-code' },
    h('label', { class: 'field-label', for: id }, label),
    ta,
    h('button', { type: 'button', class: 'btn btn-secondary', onclick: async () => toast(await copyText(text) ? '복사했어요. 채팅방에 붙여 넣어 주세요.' : '복사하지 못했어요. 글을 길게 눌러 복사해 주세요.') }, '코드 복사하기'),
    h('p', { class: 'muted small' }, `${text.length}자`),
  );
}

function qrBlock(text, fileKind) {
  const c = qrCanvas(text);
  if (!c) return null;
  const big = () => {
    const overlay = h('div', { class: 'qr-overlay', role: 'dialog', 'aria-label': '크게 띄운 QR', onclick: () => overlay.remove() },
      qrCanvas(text, 1200), h('p', {}, '화면을 누르면 닫혀요'));
    document.body.append(overlay);
  };
  const blob = new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
  return h('div', { class: 'qr-block' },
    h('div', { class: 'qr-holder', 'data-qr-version': c.dataset.version }, c),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: big }, 'QR 크게 띄우기'),
    shareButtons(blob, `easy-glass-${fileKind}-${stamp()}.png`, { sendLabel: 'QR 이미지 공유하기', saveLabel: 'QR 이미지 저장하기', hint: '채팅방에 올리면 참석자가 "사진에서 QR 읽기"로 받을 수 있어요.' }),
  );
}

// QR 상한(버전 20) 안에 들어가면 QR과 코드를 함께, 넘으면 코드만 보여 주고 안내한다.
function sendBlock(id, title, payload, fileKind) {
  const fits = fitsQr(payload);
  return h('section', { class: 'set-block', id },
    h('h2', {}, title),
    fits ? qrBlock(payload, fileKind) : h('p', { class: 'notice notice-warn', id: `${id}-too-big` },
      h('strong', {}, 'QR 한 장에 다 들어가지 않아요. '), '아래 코드를 복사해 채팅방에 올려 주세요. 소개를 줄이거나 와인 이름을 짧게 하면 QR로도 보낼 수 있어요.'),
    codeBox(`${id}-code`, payload, fits ? '코드 (채팅방에 올리기)' : '코드로 보내기'),
  );
}

export async function hostShareView(key) {
  const m = await hostGet(key);
  if (!m) { go('#/host'); return; }
  const back = `#/host/m/${key}`;
  if (!m.glasses.length) {
    mount(topbar('보내기', back), h('main', { class: 'page' }, h('h1', {}, '잔이 아직 없어요'), h('a', { class: 'btn btn-primary', href: back }, '잔 추가하러 가기')));
    return;
  }
  const revealArea = h('div', {});
  const picks = m.glasses.map((g, i) => (g.hidden ? { i, box: h('input', { type: 'checkbox', checked: true, 'data-glass': String(i) }) } : null)).filter(Boolean);
  mount(topbar('QR·코드로 보내기', back), h('main', { class: 'page host-share' },
    h('h1', {}, m.label || '모임'),
    h('p', { class: 'lead' }, `${formatDate(m.date)} · ${m.glasses.length}잔`),
    sendBlock('send-list', '1. 모임 시작: 목록 보내기', encodeList(m), 'list'),
    m.glasses.some((g) => g.hidden) ? h('section', { class: 'set-block', id: 'send-reveal-wrap' },
      h('h2', {}, '2. 나중에 공개하는 잔 공개하기'),
      h('p', { class: 'muted small' }, '공개할 잔을 고르세요. 몇 잔만 먼저 공개하고, 나머지는 나중에 다시 만들어 보내도 돼요. 참석자가 써 둔 기록은 그대로 남아요.'),
      h('div', { class: 'reveal-picks', id: 'reveal-picks' }, picks.map(({ i, box }) => h('label', { class: 'check-row' }, box,
        ` ${glassName(m, i)} · ${m.glasses[i].name || '이름 없음'}`))),
      h('button', {
        type: 'button', class: 'btn btn-primary', id: 'show-reveal',
        onclick: () => {
          const only = picks.filter((p) => p.box.checked).map((p) => p.i);
          if (!only.length) { toast('공개할 잔을 하나 이상 골라 주세요.'); return; }
          revealArea.replaceChildren(sendBlock('send-reveal', `공개 QR·코드 (${only.map((i) => glassName(m, i)).join(', ')})`, encodeReveal(m, only), 'reveal'));
        },
      }, '공개 QR·코드 만들기'),
      revealArea,
    ) : null,
  ));
}
