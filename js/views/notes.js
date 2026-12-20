// 기록 목록, 기록 보기, 저장 완료 화면
import { h, mount, go, topbar, stars, formatDate, loadData, toast } from '../ui.js';
import { SCALES, colorLabel, hueLabel, DEPTHS, NOSE_INTENSITY } from '../labels.js';
import { notes } from '../db.js';
import { noteCard, sessionCard, shareButtons } from '../share.js';
import { stamp } from '../backup.js';
import { labelParts } from '../note-model.js';
import { getMeeting, notesByGlass, meetingNotes, meetingMap, wineView } from '../meetings.js';
import { homeGuideCard } from './guides.js';
import { allPhotos, notePhotos, noteOwner, removeOwner, photoImg } from '../photos.js';
import { openViewer } from './photo-ui.js';

// 파일 이름은 영문으로 (한글 이름을 버리는 브라우저가 있음)
const cardName = (kind) => `easy-glass-${kind}-${stamp()}-${Date.now().toString(36).slice(-4)}.png`;

async function lookups() {
  const aromas = await loadData('aromas');
  const aromaMap = {};
  for (const lv of aromas.levels) for (const g of lv.groups) for (const c of g.chips) aromaMap[c.id] = c.label;
  const enrich = (n) => ({ ...n, labelLine: labelParts(n).join(' · ') });
  return { aromaLabel: (id) => aromaMap[id] || id, enrich };
}

let MEETINGS = {};
const displayName = (n) => wineView(n, MEETINGS[n.meetingKey]).title || '이름 없는 와인';

// 품종별 묶기: 적은 품종마다(블렌드는 품종마다 모두). 품종을 적지 않은 기록은 따로 묶는다.
export function grapeGroups(list) {
  const map = new Map();
  for (const n of list) {
    const keys = (n.grapes && n.grapes.length) ? n.grapes : [null];
    for (const g of keys) {
      const k = g || '';
      if (!map.has(k)) map.set(k, { key: k, title: g || '품종을 적지 않음', items: [] });
      map.get(k).items.push(n);
    }
  }
  return [...map.values()].sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1) || a.title.localeCompare(b.title, 'ko'));
}

// 기록 id → 썸네일로 쓸 사진(앞 라벨, 없으면 뒤 라벨)
let THUMBS = {};
async function loadThumbs() {
  THUMBS = {};
  for (const p of await allPhotos()) {
    if (!p.owner.startsWith('note:')) continue;
    const id = p.owner.slice(5);
    if (p.slot === 'front' || !THUMBS[id]) THUMBS[id] = p;
  }
}

function noteItem(n) {
  const t = THUMBS[n.id];
  return h('a', { class: 'note-item', href: `#/note/${n.id}` },
    t ? photoImg(t, { class: 'note-thumb', alt: '' }) : h('span', { class: 'dot', 'data-color': n.color }),
    h('span', { class: 'note-main' },
      h('span', { class: 'note-name' }, displayName(n)),
      h('span', { class: 'note-sub' }, [formatDate(n.date), colorLabel(n.color), (n.grapes || []).join(', ')].filter(Boolean).join(' · ')),
    ),
    h('span', { class: 'note-stars', 'aria-label': `별 ${n.rating || 0}개` }, stars(n.rating)),
  );
}

export async function notesView(mode = 'date') {
  const L = await lookups();
  MEETINGS = await meetingMap();
  await loadThumbs();
  const all = (await notes.all()).map(L.enrich).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt - a.createdAt));

  const search = h('input', { class: 'input', type: 'search', id: 'search', placeholder: '이름, 생산자, 산지, 품종, 향으로 찾기', 'aria-label': '기록 찾기' });
  const listBox = h('div', { class: 'note-list' });

  const tabs = h('div', { class: 'tabs', role: 'tablist' },
    [['date', '날짜순'], ['meeting', '모임별'], ['grape', '품종별']].map(([id, label]) => h('a', {
      class: 'tab' + (mode === id ? ' active' : ''), role: 'tab', 'aria-selected': String(mode === id), href: `#/notes/${id}`,
    }, label)),
  );

  const matches = (n, q) => {
    if (!q) return true;
    const hay = [n.name, n.comment, n.food, n.meetingLabel, colorLabel(n.color), ...(n.aromas || []).map(L.aromaLabel), ...(n.aromaCustom || []),
      n.producer, n.region, n.vintage, ...(n.grapes || [])].join(' ').toLowerCase();
    return hay.includes(q.toLowerCase());
  };

  function draw() {
    const q = search.value.trim();
    const list = all.filter((n) => matches(n, q));
    if (!all.length) {
      listBox.replaceChildren(h('p', { class: 'empty' }, '아직 기록이 없어요.'), h('a', { class: 'btn btn-primary', href: '#/new' }, '＋ 첫 기록 쓰기'));
      return;
    }
    if (!list.length) { listBox.replaceChildren(h('p', { class: 'empty' }, '찾는 기록이 없어요.')); return; }

    if (mode === 'meeting') {
      const groups = [];
      for (const n of list) {
        const key = n.meetingKey || '';
        let g = groups.find((x) => x.key === key);
        if (!g) { g = { key, title: key ? (n.meetingLabel || '모임') : '혼자 마신 와인', items: [] }; groups.push(g); }
        g.items.push(n);
      }
      groups.sort((a, b) => (a.key ? 0 : 1) - (b.key ? 0 : 1));
      listBox.replaceChildren(...groups.map((g) => {
        const shareHolder = h('div');
        return h('section', { class: 'group' },
          h('h2', {}, g.title, h('span', { class: 'count' }, ` ${g.items.length}개`)),
          g.items.map(noteItem),
          g.key ? h('button', {
            type: 'button', class: 'btn btn-secondary',
            onclick: (e) => {
              e.currentTarget.remove();
              shareHolder.replaceChildren(shareButtons(sessionCard(`${g.title} 기록`, g.items.map((x) => ({ ...x, name: displayName(x) }))), cardName('meeting'), { saveLabel: '사진으로 저장하기' }));
            },
          }, '이 모임 기록을 한 장으로 남기기') : null,
          shareHolder,
        );
      }));
    } else if (mode === 'grape') {
      listBox.replaceChildren(...grapeGroups(list).map((g) => h('section', { class: 'group' },
        h('h2', {}, g.title, h('span', { class: 'count' }, ` ${g.items.length}개`)), g.items.map(noteItem))));
    } else {
      listBox.replaceChildren(...list.map(noteItem));
    }
  }
  search.addEventListener('input', draw);

  mount(topbar('내 기록', '#/'), h('main', { class: 'page' },
    h('h1', {}, '내 기록'),
    tabs,
    search,
    listBox,
  ));
  draw();
}

function row(label, value) {
  if (value === '' || value === null || value === undefined) return null;
  return h('div', { class: 'detail-row' }, h('dt', {}, label), h('dd', {}, value));
}

function scaleBar(v, count) {
  return h('span', { class: 'scale-bar', 'aria-hidden': 'true' }, Array.from({ length: count }, (_, i) => h('span', { class: i <= v ? 'on' : '' })));
}

// 나중에 공개하는 잔: 공개 전에는 기다리는 안내, 공개 뒤에는 내 짐작과 실제 와인을 나란히 보여 준다(어느 쪽이 맞는지 가리지 않는다).
function blindBlock(n, wv) {
  const mine = { grapes: (n.grapes || []).join(', '), region: n.region || '', vintage: n.vintage || '' };
  if (!wv.actual) {
    return h('section', { class: 'blind-block', id: 'blind-before' },
      h('p', { class: 'notice' }, '아직 공개 전인 잔이에요. 주최자가 공개 QR이나 코드를 보여 주면 "모임 받기"로 받아 주세요. 써 둔 기록은 그대로 남아요.'),
      (mine.grapes || mine.region || mine.vintage) ? h('dl', { class: 'detail' },
        row('내 짐작: 품종', mine.grapes), row('내 짐작: 산지', mine.region), row('내 짐작: 빈티지', mine.vintage)) : null);
  }
  const a = wv.actual;
  const real = { grapes: (a.grapes || []).join(', '), region: a.region || '', vintage: a.vintage || '' };
  const rows = [['품종', 'grapes'], ['산지', 'region'], ['빈티지', 'vintage']].filter(([, k]) => mine[k] || real[k]);
  return h('section', { class: 'blind-block', id: 'blind-after' },
    h('h2', {}, `${wv.glassLabel}의 정체`),
    h('p', { class: 'lead' }, [a.name, a.producer].filter(Boolean).join(' · ')),
    rows.length ? h('table', { class: 'compare' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '내가 짐작한 것'), h('th', {}, '실제 와인'))),
      h('tbody', {}, rows.map(([label, k]) => h('tr', {}, h('th', {}, label), h('td', {}, mine[k] || '—'), h('td', {}, real[k] || '—'))))) : null,
    h('p', { class: 'muted small' }, '짐작과 실제를 나란히 두고 이야기 나눠 보세요.'));
}

export async function noteDetailView(id) {
  const L = await lookups();
  const raw = await notes.get(id);
  if (!raw) { go('#/notes'); return; }
  const n = L.enrich(raw);
  const aromaList = [...(n.aromas || []).map(L.aromaLabel), ...(n.aromaCustom || [])];
  const meeting = n.meetingKey ? await getMeeting(n.meetingKey) : null;
  MEETINGS = meeting ? { [meeting.key]: meeting } : {};
  const wv = wineView(n, meeting);
  const ph = await notePhotos(n.id);
  const photoItems = [['front', '앞 라벨'], ['back', '뒤 라벨']].filter(([k]) => ph[k]).map(([k, label]) => ({ rec: ph[k], label }));
  const look = [n.depth != null ? DEPTHS[n.depth] : '', hueLabel(n.hue)].filter(Boolean);
  const tastes = SCALES.filter((s) => n[s.id] != null);

  mount(topbar('기록 보기', '#/notes'), h('main', { class: 'page' },
    h('h1', {}, displayName(n)),
    h('p', { class: 'lead' }, [formatDate(n.date), colorLabel(n.color), n.meetingLabel].filter(Boolean).join(' · ')),
    n.rating ? h('p', { class: 'big-stars', 'aria-label': `별 ${n.rating}개` }, stars(n.rating)) : null,
    n.comment ? h('p', { class: 'quote' }, n.comment) : null,
    photoItems.length ? h('div', { class: 'photo-row', id: 'note-photos' }, photoItems.map((it, i) => h('button', {
      type: 'button', class: 'photo-thumb-btn', 'aria-label': `${it.label} 크게 보기`, onclick: () => openViewer(photoItems, i),
    }, photoImg(it.rec, { class: 'photo-thumb', alt: it.label })))) : null,

    wv.blind ? blindBlock(n, wv) : null,
    !wv.blind && n.labelLine ? h('dl', { class: 'detail' },
      row('빈티지', n.vintage),
      row('생산자', n.producer),
      row('산지', n.region),
      row('품종', (n.grapes || []).join(', ')),
    ) : null,
    look.length ? [h('h2', {}, '외관'), h('p', {}, look.join(' · '))] : null,
    (n.noseIntensity != null || aromaList.length) ? [
      h('h2', {}, '향'),
      h('dl', { class: 'detail' },
        row('세기', n.noseIntensity != null ? NOSE_INTENSITY[n.noseIntensity] : ''),
        row('느낀 향', aromaList.join(', ')),
      ),
    ] : null,
    tastes.length ? [
      h('h2', {}, '맛'),
      h('dl', { class: 'detail' }, tastes.map((s) => h('div', { class: 'detail-row' }, h('dt', {}, s.label), h('dd', {}, scaleBar(n[s.id], s.options.length), ' ', s.options[n[s.id]])))),
    ] : null,
    n.food ? [h('h2', {}, '음식과 함께'), h('p', {}, n.food)] : null,
    meeting ? h('a', { class: 'btn btn-ghost', href: `#/meeting/${meeting.key}` }, `${meeting.label || '모임'} 화면으로`) : null,

    h('h2', {}, '이 기록 남겨 두기'),
    shareButtons(noteCard({ ...n, name: displayName(n) }, L.aromaLabel), cardName('note'), { saveLabel: '사진으로 저장하기' }),

    h('div', { class: 'bottom-actions row' },
      h('a', { class: 'btn btn-secondary', href: `#/edit/${n.id}` }, '고치기'),
      h('button', {
        type: 'button', class: 'btn btn-danger',
        onclick: async () => {
          if (!confirm('이 기록을 지울까요? 지운 기록은 되돌릴 수 없어요.')) return;
          await notes.remove(n.id);
          await removeOwner(noteOwner(n.id)); // 그 기록의 사진도 함께
          toast('기록을 지웠어요.');
          go('#/notes');
        },
      }, '지우기'),
    ),
  ));
}

export async function savedView(id) {
  const L = await lookups();
  const raw = await notes.get(id);
  if (!raw) { go('#/'); return; }
  const n = L.enrich(raw);
  const isMeeting = !!n.meetingKey;
  const meeting = n.meetingKey ? await getMeeting(n.meetingKey) : null;
  MEETINGS = meeting ? { [meeting.key]: meeting } : {};
  let nextGlass = -1;
  if (meeting) {
    const byGlass = notesByGlass(meeting, await meetingNotes(meeting.key));
    nextGlass = byGlass.findIndex((x, i) => !x && i > n.glass);
    if (nextGlass < 0) nextGlass = byGlass.findIndex((x) => !x);
  }

  mount(h('main', { class: 'page' },
    h('p', { class: 'done-mark', 'aria-hidden': 'true' }, '✓'),
    h('h1', {}, '저장했어요'),
    h('p', { class: 'lead' }, `"${displayName(n)}" 기록이 이 휴대폰에 저장됐어요.`),
    shareButtons(noteCard({ ...n, name: displayName(n) }, L.aromaLabel), cardName('note'), { sendLabel: '이 기록 사진으로 공유하기', saveLabel: '사진으로 저장하기' }),
    isMeeting ? h('a', { class: 'btn btn-secondary', href: '#/backup' }, '기록 전체를 파일로 내보내기') : null,
    isMeeting ? homeGuideCard() : null,

    h('div', { class: 'bottom-actions' },
      meeting && nextGlass >= 0 ? h('a', { class: 'btn btn-primary btn-xl', href: `#/new/m/${meeting.key}/${nextGlass}` }, '＋ 다음 잔 기록하기')
        : (meeting ? null : h('a', { class: 'btn btn-primary btn-xl', href: '#/new' }, '＋ 다음 잔 기록하기')),
      meeting ? h('a', { class: meeting && nextGlass < 0 ? 'btn btn-primary btn-xl' : 'btn btn-secondary', href: `#/meeting/${meeting.key}` }, '모임 화면으로') : null,
      h('a', { class: 'btn btn-ghost', href: '#/' }, '처음 화면으로'),
    ),
  ));
}
