// 참석자: 받은 모임 화면(잔 목록)
import { h, mount, go, topbar, formatDate } from '../ui.js';
import { colorLabel } from '../labels.js';
import { getMeeting, meetingNotes, notesByGlass, glassName, favoriteIndex } from '../meetings.js';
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
      if (!!n.fav !== want) await notes.put(normalizeNote({ ...n, fav: want, updatedAt: n.updatedAt }));
    }
    meetingView(key);
  };
  const resultHolder = h('div', { id: 'result-card' });
  const makeCard = (e) => {
    e.currentTarget.remove();
    const rows = m.glasses.map((g, i) => {
      const n = byGlass[i];
      if (!n) return null;
      const open = !g.hidden || g.revealed;
      return { glass: glassName(m, i), name: open ? (g.name || '') : '나중에 공개', color: g.color, rating: n.rating, comment: n.comment, fav: i === favAt };
    }).filter(Boolean);
    const card = resultCard({ nickname: settings.get('nickname') || '', label: m.label || '모임', date: m.date, theme: m.theme || '', rows });
    resultHolder.replaceChildren(shareButtons(card, `easy-glass-result-${stamp()}.png`, { sendLabel: '결과 카드 공유하기', saveLabel: '결과 카드 내려받기' }));
  };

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
      h('button', { type: 'button', class: 'btn btn-primary', id: 'make-result', onclick: makeCard }, '결과 카드 만들기'),
      resultHolder) : null,
    pending ? h('a', { class: 'btn btn-secondary', href: '#/receive' }, '공개 QR·코드 받기') : null,
    h('a', { class: 'btn btn-ghost', href: '#/receive' }, '다른 모임 받기'),
  ));
}
