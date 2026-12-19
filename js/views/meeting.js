// 참석자: 받은 모임 화면(잔 목록)
import { h, mount, go, topbar, formatDate } from '../ui.js';
import { colorLabel } from '../labels.js';
import { getMeeting, meetingNotes, notesByGlass, glassName } from '../meetings.js';
import { labelParts } from '../note-model.js';

export async function meetingView(key) {
  const m = await getMeeting(key);
  if (!m) { go('#/receive'); return; }
  const byGlass = notesByGlass(m, await meetingNotes(key));
  const pending = m.glasses.some((g) => g.hidden && !g.revealed);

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
        note ? h('a', { class: 'btn btn-secondary small-btn', href: `#/note/${note.id}` }, '기록 보기')
          : h('a', { class: 'btn btn-primary small-btn', href: `#/new/m/${key}/${i}` }, '기록하기'),
      );
    })),
    pending ? h('a', { class: 'btn btn-ghost', href: '#/receive' }, '공개 QR·코드 받기') : null,
    h('a', { class: 'btn btn-ghost', href: '#/receive' }, '다른 모임 받기'),
  ));
}
