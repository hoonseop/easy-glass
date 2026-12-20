// 참석자: 받은 모임 화면(잔 목록)
import { h, mount, go, topbar, formatDate, toast } from '../ui.js';
import { colorLabel } from '../labels.js';
import { getMeeting, meetingNotes, notesByGlass, glassName, favoriteIndex, resolveCover, setCover, removeMeeting } from '../meetings.js';
import { notePhotos, getPhoto, putPhoto, removePhoto, meetingOwner, photoImg, PhotoError } from '../photos.js';
import { photoSlot, openViewer } from './photo-ui.js';
import { labelParts, normalizeNote } from '../note-model.js';
import { notes } from '../db.js';
import { resultCard, shareButtons } from '../share.js';
import { stamp } from '../backup.js';
import * as settings from '../settings.js';

export async function meetingView(key) {
  const m = await getMeeting(key);
  if (!m) { go('#/receive'); return; }
  const byGlass = notesByGlass(m, await meetingNotes(key));
  const pending = m.glasses.some((g) => g.hidden && !g.revealed);
  const favAt = favoriteIndex(byGlass);
  // ♥ 오늘의 한 잔: 한 모임에 하나. 다시 누르면 풀린다.
  const toggleFav = async (i) => {
    const on = !byGlass[i].fav;
    for (const [j, n] of byGlass.entries()) {
      if (!n) continue;
      const want = j === i ? on : false;
      if (!!n.fav !== want) await notes.put(normalizeNote({ ...n, fav: want, updatedAt: Date.now() }));
    }
    meetingView(key);
  };
  // ---- 결과 카드와 대표 사진 ----
  const notePh = {};
  for (const n of byGlass) if (n) notePh[n.id] = await notePhotos(n.id);
  let extra = await getPhoto(meetingOwner(key), 'extra');
  const BLIND_NOTE = '아직 공개하지 않은 잔이 있어요. 사진에 라벨이 보이지 않는지 확인해 주세요.';
  const coverHolder = h('div', { id: 'cover-pick' });
  const resultHolder = h('div', { id: 'result-card' });
  let made = false;

  const choose = async (cover) => {
    m.cover = cover;
    await setCover(key, cover);
    if (cover && cover.type === 'extra' && pending) toast(BLIND_NOTE);
    drawCover();
    if (made) makeCard();
  };
  const isOn = (c) => {
    const cur = m.cover;
    if (!cur) return false;
    if (c.type !== cur.type) return false;
    return c.type !== 'label' || (c.note === cur.note && c.slot === cur.slot);
  };
  function drawCover() {
    const now = resolveCover(m, byGlass, notePh, extra);
    const opt = (c, label, child, id) => h('button', {
      type: 'button', class: 'cover-opt' + (isOn(c) ? ' on' : ''), 'aria-pressed': String(isOn(c)), id, onclick: () => choose(c),
    }, child, h('span', { class: 'cover-opt-label' }, label));
    const labels = [];
    m.glasses.forEach((g, i) => {
      const n = byGlass[i];
      if (!n || !notePh[n.id]) return;
      for (const [slot, word] of [['front', '앞 라벨'], ['back', '뒤 라벨']]) {
        const rec = notePh[n.id][slot];
        if (rec) labels.push(opt({ type: 'label', note: n.id, slot }, `${glassName(m, i)} ${word}`, photoImg(rec, { class: 'cover-thumb', alt: '' }), `cover-${i}-${slot}`));
      }
    });
    const extraSlot = photoSlot({
      id: 'cover-extra', label: '별도 사진', addLabel: '별도 사진 붙이기 (병을 모아 찍은 사진 등)', rec: extra,
      onOpen: () => openViewer([{ rec: extra, label: '별도 사진' }]),
      onChange: async (p) => {
        try {
          if (p) { extra = await putPhoto(meetingOwner(key), 'extra', p); await choose({ type: 'extra' }); return; }
          await removePhoto(meetingOwner(key), 'extra'); extra = null;
          if (m.cover && m.cover.type === 'extra') { await choose(null); return; }
          drawCover(); if (made) makeCard();
        } catch (e) { toast(e instanceof PhotoError ? e.message : '사진을 저장하지 못했어요.'); }
      },
    });
    const fromText = { label: '고른 라벨 사진', extra: '별도 사진', default: '오늘의 한 잔 라벨 사진(기본)', none: '사진 없이' }[now.from];
    coverHolder.replaceChildren(...[
      h('h3', {}, '대표 사진 고르기'),
      h('p', { class: 'muted small', id: 'cover-now' }, `지금: ${fromText}. 고르지 않으면 오늘의 한 잔의 라벨 사진이 들어가요.`),
      labels.length ? h('div', { class: 'cover-opts', id: 'cover-labels' }, labels) : h('p', { class: 'muted small' }, '이 모임에서 붙인 라벨 사진이 아직 없어요.'),
      extraSlot,
      extra ? opt({ type: 'extra' }, '별도 사진을 대표로', null, 'cover-use-extra') : null,
      opt({ type: 'none' }, '사진 없이 만들기', null, 'cover-none'),
      m.cover ? h('button', { type: 'button', class: 'btn btn-ghost small-btn', id: 'cover-reset', onclick: () => choose(null) }, '기본값으로 되돌리기') : null,
      pending && now.from === 'extra' ? h('p', { class: 'notice notice-warn', id: 'cover-blind-note' }, BLIND_NOTE) : null,
    ].filter(Boolean));
  }

  const makeCard = async () => {
    made = true;
    const rows = m.glasses.map((g, i) => {
      const n = byGlass[i];
      if (!n) return null;
      const open = !g.hidden || g.revealed;
      return { glass: glassName(m, i), name: open ? (g.name || '') : '나중에 공개', color: g.color, rating: n.rating, comment: n.comment, fav: i === favAt };
    }).filter(Boolean);
    const cover = resolveCover(m, byGlass, notePh, extra);
    const card = resultCard({ nickname: settings.get('nickname') || '', label: m.label || '모임', date: m.date, theme: m.theme || '', rows, photo: cover.rec ? cover.rec.blob : null });
    const preview = h('img', { class: 'result-preview', id: 'result-preview', alt: '결과 카드 미리 보기', 'data-cover': cover.from });
    card.then((b) => { if (!b) return; const u = URL.createObjectURL(b); preview.addEventListener('load', () => URL.revokeObjectURL(u), { once: true }); preview.src = u; });
    resultHolder.replaceChildren(
      preview,
      shareButtons(card, `easy-glass-result-${stamp()}.png`, { sendLabel: '결과 카드 공유하기', saveLabel: '결과 카드 내려받기' }));
  };
  drawCover();

  mount(topbar('모임', '#/'), h('main', { class: 'page' },
    h('h1', {}, m.label || '오늘 모임'),
    m.date ? h('p', { class: 'lead' }, formatDate(m.date)) : null,
    m.theme || m.intro ? h('section', { class: 'meeting-intro', id: 'meeting-intro' },
      m.theme ? h('p', { class: 'meeting-theme' }, m.theme) : null,
      m.intro ? h('p', { class: 'meeting-intro-text' }, m.intro) : null) : null,
    h('h2', {}, '오늘 마시는 순서'),
    h('p', { class: 'muted' }, '마시는 잔마다 눌러서 편하게 적어 보세요. 별점만 남겨도 돼요.'),
    h('ol', { class: 'glass-list', id: 'serve-order' }, m.glasses.map((g, i) => {
      const note = byGlass[i];
      const open = !g.hidden || g.revealed;
      const title = open && g.name ? `${glassName(m, i)} · ${g.name}` : glassName(m, i);
      const line = open ? labelParts(g).join(' · ') : '나중에 공개';
      return h('li', { class: 'glass-item' },
        h('span', { class: 'dot', 'data-color': g.color }),
        h('span', { class: 'glass-main' },
          h('span', { class: 'glass-title' }, title),
          line ? h('span', { class: 'note-sub' }, line) : null,
          g.color ? h('span', { class: 'note-sub' }, colorLabel(g.color)) : null),
        note ? h('span', { class: 'row-actions' },
          h('button', {
            type: 'button', class: 'btn btn-ghost small-btn fav-btn' + (note.fav ? ' on' : ''), 'aria-pressed': String(!!note.fav),
            'aria-label': `${glassName(m, i)} 오늘의 한 잔으로 고르기`, onclick: () => toggleFav(i),
          }, note.fav ? '♥' : '♡'),
          h('a', { class: 'btn btn-secondary small-btn', href: `#/note/${note.id}` }, '기록 보기'))
          : h('a', { class: 'btn btn-primary small-btn', href: `#/new/m/${key}/${i}` }, '기록하기'),
      );
    })),
    byGlass.some(Boolean) ? h('p', { class: 'muted small' }, '♡를 누르면 오늘의 한 잔으로 골라요. 고르지 않으면 별점이 가장 높은 잔이 결과 카드에 들어가요.') : null,
    byGlass.some(Boolean) ? h('section', { class: 'set-block' },
      h('h2', {}, '오늘 모임 결과 카드'),
      h('p', { class: 'muted small' }, '내가 남긴 별점과 소감을 한 장으로 모아요. 다른 사람 기록은 들어가지 않아요.'),
      coverHolder,
      h('button', { type: 'button', class: 'btn btn-primary', id: 'make-result', onclick: makeCard }, '결과 카드 만들기'),
      resultHolder) : null,
    pending ? h('a', { class: 'btn btn-secondary', href: '#/receive' }, '공개 QR·코드 받기') : null,
    h('a', { class: 'btn btn-ghost', href: '#/receive' }, '다른 모임 받기'),
    h('button', {
      type: 'button', class: 'btn btn-danger', id: 'remove-meeting',
      onclick: async () => {
        if (!confirm('이 모임을 지울까요? 모임 정보와 별도 사진이 지워져요. 이 모임에서 쓴 기록과 라벨 사진은 남아요.')) return;
        await removeMeeting(key);
        toast('모임을 지웠어요. 기록은 그대로 있어요.');
        go('#/');
      },
    }, '이 모임 지우기'),
  ));
}
