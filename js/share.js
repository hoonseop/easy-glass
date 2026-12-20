// 기록을 이미지 카드로 만들고, 휴대폰 기본 공유 창으로 보내거나 파일로 저장한다.
import { h, toast, stars, formatDate } from './ui.js';
import { SCALES, colorLabel, hueLabel, DEPTHS, NOSE_INTENSITY } from './labels.js';
import * as settings from './settings.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", "Segoe UI", sans-serif';
const W = 1080;
const PAD = 72;
const WINE = '#3d5a3a';

function font(size, weight = 400) { return `${weight} ${size}px ${FONT}`; }

function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = ch; }
      else line = test;
    }
    lines.push(line);
  }
  return lines;
}

// 높이를 먼저 계산한 뒤 그리기 위해, 그리기 명령을 모아 두는 방식
function layout(build) {
  const probe = document.createElement('canvas').getContext('2d');
  const ops = [];
  let y = 0;
  const api = {
    get y() { return y; },
    gap(n) { y += n; },
    text(str, size, { weight = 400, color = '#111', maxWidth = W - PAD * 2, x = PAD, lh = 1.4 } = {}) {
      probe.font = font(size, weight);
      const lines = wrap(probe, str, maxWidth);
      for (const l of lines) {
        ops.push({ t: 'text', s: l, x, y: y + size, size, weight, color });
        y += size * lh;
      }
    },
    textAt(str, size, x, yy, { weight = 400, color = '#111' } = {}) {
      ops.push({ t: 'text', s: str, x, y: yy + size, size, weight, color });
    },
    rect(x, yy, w, hh, color, r = 0) { ops.push({ t: 'rect', x, y: yy, w, h: hh, color, r }); },
    image(src, x, yy, w, hh) { ops.push({ t: 'img', src, x, y: yy, w, h: hh }); },
    advance(n) { y += n; },
  };
  build(api);
  return { ops, height: Math.ceil(y) };
}

function render({ ops, height }) {
  const c = document.createElement('canvas');
  c.width = W; c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fffdf8';
  ctx.fillRect(0, 0, W, height);
  for (const op of ops) {
    if (op.t === 'img') {
      ctx.drawImage(op.src, op.x, op.y, op.w, op.h);
    } else if (op.t === 'rect') {
      ctx.fillStyle = op.color;
      if (op.r && ctx.roundRect) { ctx.beginPath(); ctx.roundRect(op.x, op.y, op.w, op.h, op.r); ctx.fill(); }
      else ctx.fillRect(op.x, op.y, op.w, op.h);
    } else {
      ctx.font = font(op.size, op.weight);
      ctx.fillStyle = op.color;
      ctx.fillText(op.s, op.x, op.y);
    }
  }
  return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
}

function header(api, title, sub) {
  const top = api.y;
  api.rect(0, top, W, 170, WINE);
  api.gap(46);
  api.text(title, 44, { weight: 700, color: '#fff' });
  if (sub) api.text(sub, 32, { color: '#dfe9d9' });
  api.gap(top + 170 - api.y + 50);
}

// 대표 사진: 잘리지 않게 전체를 보이고, 카드 너비(1080)에 맞추되 높이는 PHOTO_MAX_H까지.
// 세로 사진처럼 좁아지면 양옆은 옅은 바탕으로 채워 가운데에 둔다.
export const PHOTO_MAX_H = 1080;
export function photoBox(w, h) {
  const k = Math.min(W / w, PHOTO_MAX_H / h);
  const dw = Math.round(w * k); const dh = Math.round(h * k);
  return { x: Math.round((W - dw) / 2), w: dw, h: dh };
}
function coverPhoto(api, bm) {
  const b = photoBox(bm.width, bm.height);
  api.rect(0, api.y, W, b.h, '#efeae0');
  api.image(bm, b.x, api.y, b.w, b.h);
  api.gap(b.h);
}

function footer(api, { noNick = false } = {}) {
  api.gap(30);
  api.rect(PAD, api.y, W - PAD * 2, 3, '#d9e2d3');
  api.gap(24);
  const nick = !noNick && settings.get('shareNickname') ? settings.get('nickname') : '';
  api.text((nick ? `${nick} · ` : '') + '편안하게 와인 한 잔', 30, { color: '#555' });
  api.gap(40);
}

function section(api, label) {
  api.gap(18);
  api.text(label, 34, { weight: 700, color: WINE });
  api.gap(4);
}

// 향: '세기: 중간' 줄과 향 목록 줄을 나눈다(기록 보기 화면과 같은 방식)
export function noseLines(note, aromaLabel) {
  const lines = [];
  if (note.noseIntensity != null) lines.push(`세기: ${NOSE_INTENSITY[note.noseIntensity]}`);
  const aromas = [...(note.aromas || []).map(aromaLabel), ...(note.aromaCustom || [])];
  if (aromas.length) lines.push(aromas.join(', '));
  return lines;
}

export function noteCard(note, aromaLabel) {
  return render(layout((api) => {
    header(api, '편안하게 와인 한 잔', [formatDate(note.date), note.meetingLabel].filter(Boolean).join(' · '));
    api.text(note.name || '(이름 없음)', 60, { weight: 800, lh: 1.25 });
    api.gap(8);
    if (note.color) api.text(colorLabel(note.color), 36, { color: '#333' });
    if (note.labelLine) api.text(note.labelLine, 32, { color: '#555' });
    if (note.rating) api.text(stars(note.rating), 56, { color: '#b8860b' });

    if (note.comment) { api.gap(6); api.text(note.comment, 40, { weight: 600 }); }

    const look = [note.depth != null ? DEPTHS[note.depth] : '', hueLabel(note.hue)].filter(Boolean).join(' · ');
    if (look) { section(api, '외관'); api.text(look, 36); }

    const nose = noseLines(note, aromaLabel);
    if (nose.length) { section(api, '향'); for (const line of nose) api.text(line, 36); }

    const tastes = SCALES.filter((sc) => note[sc.id] != null);
    if (tastes.length) section(api, '맛');
    for (const sc of tastes) {
      const v = note[sc.id];
      const rowY = api.y;
      api.textAt(sc.label, 36, PAD, rowY, { weight: 600 });
      const bx = PAD + 200;
      const n = sc.options.length;
      const bw = Math.floor(360 / n);
      for (let i = 0; i < n; i++) api.rect(bx + i * bw, rowY + 6, bw - 12, 34, i <= v ? WINE : '#e1e8dc', 17);
      api.textAt(sc.options[v], 34, bx + 390, rowY, { color: '#333' });
      api.gap(62);
    }

    if (note.food) { section(api, '음식과 함께'); api.text(note.food, 34); }
    footer(api);
  }));
}

export function sessionCard(title, notes) {
  return render(layout((api) => {
    header(api, title, `${notes.length}잔의 기록`);
    for (const n of notes) {
      api.text(n.name || '(이름 없음)', 44, { weight: 700, lh: 1.3 });
      if (n.labelLine) api.text(n.labelLine, 30, { color: '#555' });
      api.text([colorLabel(n.color), n.rating ? stars(n.rating) : ''].filter(Boolean).join('  '), 32, { color: '#333' });
      if (n.comment) api.text(n.comment, 32, { color: '#444' });
      api.gap(12);
      api.rect(PAD, api.y, W - PAD * 2, 2, '#e6ece1');
      api.gap(26);
    }
    footer(api);
  }));
}

// 모임 결과 카드: 별칭, 모임 이름·날짜·테마, 잔마다 내 별점과 소감, 오늘의 한 잔(♥).
// 가격·회비는 받지도 그리지도 않는다. 글꼴은 휴대폰 기본 글꼴만 쓴다.
// photo: 대표 사진 Blob(없으면 null). 맨 위에 두고 그 아래는 사진이 없을 때와 같다.
export async function resultCard({ nickname, label, date, theme, rows, photo = null }) {
  let bm = null;
  if (photo) { try { bm = await createImageBitmap(photo); } catch (e) { bm = null; } }
  return render(layout((api) => {
    if (bm) coverPhoto(api, bm);
    header(api, label, [formatDate(date), nickname ? `${nickname}님의 기록` : ''].filter(Boolean).join(' · '));
    if (theme) { api.text(theme, 38, { weight: 700, color: WINE }); api.gap(10); }
    const fav = rows.find((r) => r.fav);
    if (fav) {
      api.text('♥ 오늘의 한 잔', 32, { weight: 700, color: '#a0522d' });
      api.text([fav.glass, fav.name].filter(Boolean).join(' · '), 46, { weight: 800, lh: 1.3 });
      if (fav.rating) api.text(stars(fav.rating), 44, { color: '#b8860b' });
      api.gap(18);
    }
    api.rect(PAD, api.y, W - PAD * 2, 3, '#d9e2d3');
    api.gap(30);
    for (const r of rows) {
      api.text(`${r.fav ? '♥ ' : ''}${[r.glass, r.name].filter(Boolean).join(' · ')}`, 40, { weight: 700, lh: 1.3 });
      const sub = [colorLabel(r.color), r.rating ? stars(r.rating) : ''].filter(Boolean).join('  ');
      if (sub) api.text(sub, 32, { color: '#333' });
      if (r.comment) api.text(r.comment, 32, { color: '#444' });
      api.gap(12);
      api.rect(PAD, api.y, W - PAD * 2, 2, '#e6ece1');
      api.gap(26);
    }
    footer(api, { noNick: true });
  }));
}

// ---- 보내기·저장 ----

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
}

export function canShareFile(file) {
  try { return !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { return false; }
}

// 공유 창은 버튼을 누른 순간에 바로 열어야 하므로, 파일을 미리 만들어 둔 뒤 버튼을 보여 준다.
export function shareButtons(blobPromise, filename, { sendLabel = '공유하기', saveLabel = '파일로 저장하기', onDone, hint: hintText } = {}) {
  let file = null;
  const send = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, '준비 중…');
  const save = h('button', { type: 'button', class: 'btn btn-secondary', disabled: true }, saveLabel);
  const hint = h('p', { class: 'hint' }, hintText || '공유 창에서 메모, 드라이브, 나에게 보내기 등 편한 곳을 골라 두세요.');
  const wrap = h('div', { class: 'share-box' }, send, hint, save);

  blobPromise.then((blob) => {
    file = new File([blob], filename, { type: blob.type });
    if (canShareFile(file)) {
      send.disabled = false;
      send.textContent = sendLabel;
    } else {
      // 공유 창을 못 여는 환경: 저장만 안내
      send.remove();
      hint.textContent = '이 휴대폰에서는 바로 공유가 안 돼요. 대신 파일로 저장해 주세요.';
    }
    save.disabled = false;
  }).catch(() => { send.textContent = '만들지 못했어요'; });

  send.addEventListener('click', async () => {
    if (!file) return;
    try {
      await navigator.share({ files: [file], title: filename });
      onDone && onDone('shared');
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 사용자가 닫음
      download(file, filename);
      onDone && onDone('saved');
    }
  });
  save.addEventListener('click', () => {
    if (!file) return;
    download(file, filename);
    toast('저장했어요. 휴대폰의 "다운로드" 또는 "파일"에서 찾을 수 있어요.');
    onDone && onDone('saved');
  });
  return wrap;
}
