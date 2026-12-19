import { h, mount } from '../ui.js';
import * as settings from '../settings.js';
import { notes } from '../db.js';
import { unsavedCount } from '../backup.js';
import { listMeetings } from '../meetings.js';
import { homeGuideCard } from './guides.js';

export async function homeView() {
  const nick = settings.get('nickname');
  const count = await notes.count();
  const unsaved = await unsavedCount();
  // 최근 2주 안에 받은 모임은 처음 화면에서 바로 열 수 있게
  const recent = (await listMeetings()).filter((m) => Date.now() - (m.receivedAt || 0) < 14 * 24 * 3600 * 1000).slice(0, 2);

  mount(h('main', { class: 'page home' },
    h('h1', { class: 'home-title' }, '편안하게 와인 한 잔'),
    h('p', { class: 'beta-tag' }, '시험판'),
    nick ? h('p', { class: 'lead' }, `${nick}님, 반가워요.`) : null,

    h('nav', { class: 'menu' },
      h('a', { class: 'btn btn-meeting btn-xl', href: '#/receive' }, '모임 받기'),
      h('p', { class: 'muted small center' }, 'QR 찍기 · 코드 넣기 · 사진에서 QR 읽기'),
      recent.map((m) => h('a', { class: 'btn btn-secondary', href: `#/meeting/${m.key}` }, `${m.label || '모임'} ›`)),
      h('a', { class: 'btn btn-primary btn-xl', href: '#/new' }, '＋ 혼자 기록하기'),
      h('a', { class: 'btn btn-secondary', href: '#/notes' }, `내 기록 보기 (${count}개)`),
    ),

    unsaved > 0 ? h('a', { class: 'notice notice-warn', href: '#/backup' },
      h('strong', {}, `파일로 내보내지 않은 기록이 ${unsaved}개 있어요.`),
      h('span', {}, ' 눌러서 내보내기 ›')) : null,
    homeGuideCard(),

    h('details', { class: 'set-block more', id: 'menu-more' },
      h('summary', {}, '메뉴'),
      h('a', { class: 'btn btn-secondary', href: '#/host' }, '모임 만들기 (주최자)'),
      h('a', { class: 'btn btn-secondary', href: '#/learn' }, '더 알아보기 (품종 카드 · 용어집)'),
      h('a', { class: 'btn btn-ghost', href: '#/settings' }, '설정 · 글자 크기 · 기록 내보내기'),
    ),
  ));
}
