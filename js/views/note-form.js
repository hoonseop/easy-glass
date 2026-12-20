// 기록 쓰기: 한 화면. 와인 이름·종류 다음에 별점과 소감, 그 아래 라벨 정보, 외관·향·맛은 펼쳐서 적는다.
// 모든 항목은 선택이다. 아무것도 적지 않아도 저장할 수 있고, 빈 항목을 묻거나 막지 않는다.
import { h, mount, go, helpButton, choiceGroup, today, loadData, toast } from '../ui.js';
import { COLORS, DEPTHS, huesFor, NOSE_INTENSITY, SCALES, tanninMode, colorLabel } from '../labels.js';
import { notes, meta, newId } from '../db.js';
import * as settings from '../settings.js';
import { emptyNote, normalizeNote, vintageError, LABEL_FIELDS, GRAPE_SUGGESTIONS, cleanGrapes } from '../note-model.js';
import { getMeeting, meetingNotes, notesByGlass, glassName, recentMeeting, wineView } from '../meetings.js';
import { notePhotos, noteOwner, putPhoto, removePhoto, PhotoError } from '../photos.js';
import { photoSlot, openViewer, LIVE_TEXT_HINT } from './photo-ui.js';

const hasContent = (d) => !!(d.name || d.rating || d.comment);

// mk: 모임 잔에서 쓰기 { key, glass }
export async function noteFormView(editId, mk = null) {
  const [help, aromas] = await Promise.all([loadData('help'), loadData('aromas')]);

  let d;
  let meeting = null;
  let remember = true; // 최근 이름 목록에 넣을지(나중에 공개하는 잔은 넣지 않음)
  if (editId) {
    const n = await notes.get(editId);
    if (!n) { go('#/notes'); return; }
    d = { ...emptyNote(), ...n };
    if (d.meetingKey) { meeting = await getMeeting(d.meetingKey); remember = !d.pendingName; }
  } else if (mk) {
    meeting = await getMeeting(mk.key);
    const gi = Number(mk.glass);
    const g = meeting && meeting.glasses[gi];
    if (!g) { go(meeting ? `#/meeting/${mk.key}` : '#/receive'); return; }
    const existing = notesByGlass(meeting, await meetingNotes(mk.key))[gi];
    if (existing) { go(`#/edit/${existing.id}`); return; }
    d = {
      ...emptyNote(), meetingKey: meeting.key, glass: gi, meetingLabel: meeting.label || '',
      date: meeting.date || today(), color: g.color || null,
    };
    if (g.hidden && !g.revealed) {
      d.name = `${glassName(meeting, gi)} (나중에 공개)`; d.pendingName = true; remember = false;
    } else {
      d.name = g.name || glassName(meeting, gi);
      for (const k of LABEL_FIELDS) d[k] = Array.isArray(g[k]) ? [...g[k]] : (g[k] ?? d[k]);
    }
  } else {
    const draft = await meta.get('draft');
    if (draft && !draft.id && hasContent(draft)) {
      const resume = await askResume(draft);
      d = resume ? normalizeNote({ ...emptyNote(), ...draft }) : emptyNote();
    } else d = emptyNote();
    if (!d.date) d.date = today();
  }

  const inMeeting = !!d.meetingKey;
  // 라벨 사진: 지금 보이는 사진(ph)과 저장할 때 바꿀 것(chg: 자리 → 새 사진 | null=지우기)
  const ph = editId ? await notePhotos(editId) : { front: null, back: null };
  const chg = {};
  const saveDraft = () => { if (!editId && !inMeeting) meta.set('draft', d); };
  const todayMeeting = editId || inMeeting ? null : await recentMeeting();
  const noTannin = () => tanninMode(d.color) === 'hidden';
  const changed = () => saveDraft();

  // ---- 작은 도구 ----
  const textInput = (id, key, { max = '60', ph = '', mode = null } = {}) => {
    const el = h('input', { class: 'input', type: 'text', id, maxlength: max, value: d[key] || '', placeholder: ph, autocomplete: 'off', inputmode: mode });
    el.addEventListener('input', () => { d[key] = el.value; changed(); });
    return el;
  };
  const pick = (key, options, label) => choiceGroup(options, d[key], (v) => { d[key] = v; changed(); }, { label, clearable: true });
  const fold = (id, title, sub, ...body) => h('details', { class: 'label-more fold', id },
    h('summary', {}, title, sub ? h('span', { class: 'muted small' }, ` ${sub}`) : null), ...body);

  // ---- 와인 이름·종류 ----
  function nameBlock() {
    if (inMeeting) return null;
    const input = textInput('wine-name', 'name', { ph: '라벨에 적힌 이름 (몰라도 괜찮아요)' });
    const recent = settings.recentWines();
    const glasses = todayMeeting ? todayMeeting.glasses.map((g, i) => ({ g, i })).filter(({ g }) => !g.hidden || g.revealed) : [];
    return [
      glasses.length ? [
        h('p', { class: 'field-label' }, `오늘 모임 잔에서 고르기 (${todayMeeting.label || '오늘 모임'})`),
        h('div', { class: 'chips' }, glasses.map(({ g, i }) => h('button', {
          type: 'button', class: 'chip',
          onclick: async () => { await meta.remove('draft'); go(`#/new/m/${todayMeeting.key}/${i}`); },
        }, `${glassName(todayMeeting, i)} · ${g.name || ''}`))),
      ] : null,
      h('label', { class: 'field-label', for: 'wine-name' }, '와인 이름'),
      input,
      recent.length ? [
        h('p', { class: 'muted small' }, '최근에 쓴 이름'),
        h('div', { class: 'chips' }, recent.map((w) => h('button', {
          type: 'button', class: 'chip',
          onclick: () => {
            d.name = w.name;
            for (const k of LABEL_FIELDS) d[k] = Array.isArray(w[k]) ? [...w[k]] : w[k];
            changed(); draw();
          },
        }, w.name))),
      ] : null,
    ];
  }

  function colorBlock() {
    return [
      h('p', { class: 'field-label' }, '와인 종류'),
      choiceGroup(COLORS, d.color, (v) => {
        d.color = v;
        if (!huesFor(v).some((x) => x.id === d.hue)) d.hue = null;
        if (noTannin()) d.tannin = null;
        changed(); redrawFolds();
      }, { label: '와인 종류', clearable: true, small: true }),
    ];
  }

  // ---- 별점과 소감 ----
  function ratingBlock() {
    const starWrap = h('div', { class: 'stars', role: 'radiogroup', 'aria-label': '마음에 든 정도' });
    const drawStars = () => starWrap.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', {
      type: 'button', class: 'star' + (n <= d.rating ? ' on' : ''), role: 'radio', 'aria-checked': String(n === d.rating), 'aria-label': `별 ${n}개`,
      onclick: () => { d.rating = d.rating === n ? 0 : n; changed(); drawStars(); },
    }, n <= d.rating ? '★' : '☆')));
    drawStars();
    const ta = h('textarea', { class: 'input', id: 'comment', rows: '2', maxlength: '100', placeholder: '예: 상큼해서 여름에 또 마시고 싶다' });
    ta.value = d.comment;
    ta.addEventListener('input', () => { d.comment = ta.value; changed(); });
    return [
      h('p', { class: 'field-label' }, '마음에 든 만큼 별을 눌러 보세요'),
      starWrap,
      h('label', { class: 'field-label', for: 'comment' }, '한 줄 소감'),
      ta,
    ];
  }

  // ---- 라벨 사진 (앞 한 장, 원하면 뒤 한 장) ----
  const photoHolder = h('section', { class: 'photo-block', id: 'label-photos' });
  function drawPhotos() {
    const v = inMeeting ? wineView(d, meeting) : null;
    if (v && v.blind && !v.actual) {
      photoHolder.replaceChildren(h('p', { class: 'muted small', id: 'photo-blind' }, '공개된 뒤에 라벨 사진을 붙일 수 있어요.'));
      return;
    }
    const items = ['front', 'back'].filter((k) => ph[k]).map((k) => ({ rec: ph[k], label: k === 'front' ? '앞 라벨' : '뒤 라벨' }));
    const slot = (k, label, addLabel) => photoSlot({
      id: `photo-${k}`, label, addLabel, rec: ph[k],
      onChange: (p) => { ph[k] = p; chg[k] = p; drawPhotos(); },
      onOpen: () => openViewer(items, items.findIndex((x) => x.rec === ph[k])),
    });
    photoHolder.replaceChildren(...[
      h('p', { class: 'field-label' }, '라벨 사진'),
      slot('front', '앞 라벨', '라벨 사진 붙이기'),
      ph.front || ph.back ? slot('back', '뒤 라벨', '뒤 라벨도 붙이기') : null,
      ph.front || ph.back ? h('p', { class: 'muted small' }, LIVE_TEXT_HINT) : null,
    ].filter(Boolean));
  }

  // ---- 빈티지·생산자·산지·품종 (펼치지 않고 보이는 칸) ----
  function labelBlock() {
    const vint = h('input', { class: 'input', type: 'text', id: 'vintage', inputmode: 'numeric', maxlength: '4', placeholder: '예: 2019', value: d.vintage === 'NV' ? '' : d.vintage, autocomplete: 'off' });
    const nvBtn = h('button', { type: 'button', class: 'chip' + (d.vintage === 'NV' ? ' selected' : ''), 'aria-pressed': String(d.vintage === 'NV') }, 'NV');
    const vErr = h('p', { class: 'muted small', id: 'vintage-hint', hidden: true });
    vint.addEventListener('input', () => {
      d.vintage = vint.value.trim();
      nvBtn.classList.remove('selected'); nvBtn.setAttribute('aria-pressed', 'false');
      const msg = vintageError(d.vintage); vErr.textContent = msg; vErr.hidden = !msg;
      changed();
    });
    nvBtn.addEventListener('click', () => {
      const on = d.vintage !== 'NV';
      d.vintage = on ? 'NV' : ''; vint.value = ''; vErr.hidden = true;
      nvBtn.classList.toggle('selected', on); nvBtn.setAttribute('aria-pressed', String(on));
      changed();
    });

    // 품종: 고정 목록 없이 자유 입력. 추천 칩은 눌러 넣기 편하게 돕는 것뿐이다.
    const picked = h('div', { class: 'chips', id: 'grape-picked' });
    const sugg = h('div', { class: 'chips', id: 'grape-suggest', role: 'group', 'aria-label': '자주 쓰는 품종' });
    const drawGrapes = () => {
      picked.replaceChildren(...d.grapes.map((g) => h('button', {
        type: 'button', class: 'chip selected', 'aria-label': `${g} 빼기`,
        onclick: () => { d.grapes = d.grapes.filter((x) => x !== g); changed(); drawGrapes(); },
      }, g, ' ✕')));
      sugg.replaceChildren(...GRAPE_SUGGESTIONS.filter((g) => !d.grapes.includes(g)).map((g) => h('button', {
        type: 'button', class: 'chip',
        onclick: () => { d.grapes = cleanGrapes([...d.grapes, g]); changed(); drawGrapes(); },
      }, g)));
    };
    drawGrapes();
    const custom = h('input', { class: 'input', type: 'text', id: 'grape-input', maxlength: '30', placeholder: '예: 가메, 진판델', autocomplete: 'off' });
    const addCustom = () => { d.grapes = cleanGrapes([...d.grapes, custom.value]); custom.value = ''; changed(); drawGrapes(); };
    custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });

    const blind = inMeeting && wineView(d, meeting).blind;
    return h('section', { class: 'label-block' },
      blind ? h('p', { class: 'notice', id: 'blind-hint' }, '나중에 공개하는 잔이에요. 빈티지·산지·품종을 짐작해 적어 두면, 공개된 뒤 실제 와인과 나란히 볼 수 있어요. 안 적어도 괜찮아요.') : null,
      h('label', { class: 'field-label', for: 'vintage' }, '빈티지'),
      h('div', { class: 'inline-form' }, vint, nvBtn), vErr,
      h('label', { class: 'field-label', for: 'producer' }, '생산자'),
      textInput('producer', 'producer', { ph: '라벨에 적힌 만든 곳' }),
      h('label', { class: 'field-label', for: 'region' }, '산지'),
      textInput('region', 'region', { max: '40', ph: '예: 프랑스 보르도, 칠레' }),
      h('label', { class: 'field-label', for: 'grape-input' }, '품종'),
      h('p', { class: 'muted small' }, d.pendingName ? '맛과 향으로 짐작해 봐도 재미있어요.' : '라벨에 있거나 짐작이 가면 적어 보세요.'),
      picked,
      h('div', { class: 'inline-form' }, custom, h('button', { type: 'button', class: 'btn btn-secondary', onclick: addCustom }, '넣기')),
      sugg,
    );
  }

  // ---- 펼쳐서 적는 항목 ----
  const foldHolder = h('div', { id: 'folds' });
  const openState = {};
  function redrawFolds() {
    foldHolder.querySelectorAll('details').forEach((x) => { openState[x.id] = x.open; });
    foldHolder.replaceChildren(...folds());
    foldHolder.querySelectorAll('details').forEach((x) => { if (openState[x.id]) x.open = true; });
  }
  const helpRow = (text) => (text ? h('div', { class: 'help-row' }, helpButton(text)) : null);

  function folds() {
    const look = fold('fold-look', '외관', '색을 보고',
      h('p', { class: 'field-label' }, '색이 얼마나 진한가요?'), helpRow(help.depth), pick('depth', DEPTHS, '진하기'),
      h('p', { class: 'field-label' }, '어떤 색에 가까운가요?'), helpRow(help.hue), pick('hue', huesFor(d.color), '색'),
    );
    const sel = new Set(d.aromas);
    const custom = h('input', { class: 'input', type: 'text', id: 'aroma-custom', maxlength: '20', placeholder: '예: 생강' });
    const customList = h('div', { class: 'chips' });
    const drawCustom = () => customList.replaceChildren(...d.aromaCustom.map((t) => h('button', {
      type: 'button', class: 'chip selected', 'aria-label': `${t} 빼기`,
      onclick: () => { d.aromaCustom = d.aromaCustom.filter((x) => x !== t); changed(); drawCustom(); },
    }, t, ' ✕')));
    drawCustom();
    const addCustom = () => {
      const v = custom.value.trim();
      if (v && !d.aromaCustom.includes(v)) { d.aromaCustom = [...d.aromaCustom, v]; changed(); drawCustom(); }
      custom.value = '';
    };
    custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });
    const nose = fold('fold-nose', '향', '냄새를 맡고',
      h('p', { class: 'field-label' }, '향이 잘 느껴지나요?'), helpRow(help.noseIntensity), pick('noseIntensity', NOSE_INTENSITY, '향의 세기'),
      h('p', { class: 'field-label' }, '떠오르는 향이 있으면 눌러 보세요'), helpRow(help.aromas),
      aromas.levels.map((lv) => h('section', { class: 'aroma-level' },
        h('h3', {}, lv.label, h('span', { class: 'muted small' }, ` ${lv.hint}`)),
        lv.groups.map((g) => h('div', { class: 'aroma-group' },
          h('h4', {}, g.label),
          h('div', { class: 'chips' }, g.chips.map((c) => {
            const b = h('button', {
              type: 'button', class: 'chip' + (sel.has(c.id) ? ' selected' : ''), 'aria-pressed': String(sel.has(c.id)),
              onclick: () => {
                if (sel.has(c.id)) sel.delete(c.id); else sel.add(c.id);
                d.aromas = [...sel]; changed();
                b.classList.toggle('selected', sel.has(c.id));
                b.setAttribute('aria-pressed', String(sel.has(c.id)));
              },
            }, c.label);
            return b;
          })),
          g.chips.filter((c) => c.help).map((c) => h('div', { class: 'help-row chip-help', 'data-chip': c.id },
            h('span', { class: 'muted small' }, `${c.label}: `), helpButton(c.help))),
        )),
      )),
      h('p', { class: 'field-label' }, '목록에 없는 향'),
      h('div', { class: 'inline-form' }, custom, h('button', { type: 'button', class: 'btn btn-secondary', onclick: addCustom }, '넣기')),
      customList,
    );
    const taste = fold('fold-taste', '맛', '한 모금 머금고',
      SCALES.filter((s) => !(s.id === 'tannin' && noTannin())).map((s) => h('div', { class: 'scale-block', 'data-scale': s.id },
        h('p', { class: 'field-label' }, `${s.label} · ${s.ask}`), helpRow(help[s.id]), pick(s.id, s.options, s.label))),
    );
    const foodTa = h('textarea', { class: 'input', id: 'food', rows: '2', maxlength: '200', placeholder: '예: 치즈와 먹으니 덜 떫었다' });
    foodTa.value = d.food;
    foodTa.addEventListener('input', () => { d.food = foodTa.value; changed(); });
    const food = fold('fold-food', '음식과 함께', '', helpRow(help.food), foodTa);
    return [look, nose, taste, food];
  }

  async function quit() {
    if (editId) { go(`#/note/${editId}`); return; }
    if (inMeeting) { go(`#/meeting/${d.meetingKey}`); return; }
    saveDraft();
    if (hasContent(d)) toast('쓰던 기록은 남겨 두었어요. 다음에 이어서 쓸 수 있어요.');
    go('#/');
  }

  async function save() {
    const now = Date.now();
    if (vintageError(d.vintage)) d.vintage = ''; // 알아볼 수 없는 빈티지는 막지 않고 비운다
    const note = normalizeNote({
      ...d, name: (d.name || '').trim(), producer: (d.producer || '').trim(), region: (d.region || '').trim(),
      id: d.id || newId(), createdAt: d.createdAt || now, updatedAt: now,
    });
    if (noTannin()) note.tannin = null;
    await notes.put(note);
    // 사진은 기록을 저장한 다음에. 사진 저장이 실패해도 기록은 지킨다.
    let photoFail = false;
    for (const [k, p] of Object.entries(chg)) {
      try {
        if (p) await putPhoto(noteOwner(note.id), k, p);
        else await removePhoto(noteOwner(note.id), k);
      } catch (e) { photoFail = true; if (!(e instanceof PhotoError)) console.error(e); }
    }
    if (remember) await settings.rememberWine(note);
    if (!editId) await meta.remove('draft');
    go(`#/saved/${note.id}`);
    if (photoFail) setTimeout(() => toast('사진을 저장하지 못했어요. 기록은 저장됐어요.'), 300);
  }

  function draw() {
    const glassTitle = inMeeting ? [wineView(d, meeting).title || d.name, colorLabel(d.color)].filter(Boolean).join(' · ') : '';
    mount(
      h('header', { class: 'topbar' },
        h('button', { class: 'back', type: 'button', onclick: quit }, '그만 쓰기'),
        h('span', { class: 'topbar-title' }, editId ? '기록 고치기' : '기록하기'),
        h('span'),
      ),
      h('main', { class: 'page note-form' },
        h('h1', {}, inMeeting ? glassTitle : '어떤 와인이었나요?'),
        h('p', { class: 'muted' }, '적고 싶은 것만 적어도 괜찮아요. 비워 둔 칸은 그대로 저장돼요.'),
        nameBlock(),
        colorBlock(),
        ratingBlock(),
        photoHolder,
        labelBlock(),
        h('h2', { class: 'fold-title' }, '조금 더 적어 보고 싶다면'),
        foldHolder,
        h('div', { class: 'bottom-actions sticky-save' },
          h('button', { type: 'button', class: 'btn btn-primary btn-xl', id: 'save-note', onclick: save }, '저장하기')),
      ),
    );
    redrawFolds();
    drawPhotos();
  }

  draw();
}

function askResume(draft) {
  return new Promise((resolve) => {
    mount(h('main', { class: 'page' },
      h('h1', {}, '쓰다 만 기록이 있어요'),
      h('p', { class: 'lead' }, draft.name ? `"${draft.name}" 기록을 이어서 쓸까요?` : '쓰던 기록을 이어서 쓸까요?'),
      h('div', { class: 'bottom-actions' },
        h('button', { type: 'button', class: 'btn btn-primary btn-xl', onclick: () => resolve(true) }, '이어서 쓰기'),
        h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => resolve(false) }, '새로 쓰기'),
      ),
    ));
  });
}
