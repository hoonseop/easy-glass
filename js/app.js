// 앱 시작과 화면 이동
import { loadSettings, get } from './settings.js';
import { registerWorker } from './update.js';
import { requestPersist, migrateNotes } from './db.js';
import { isStandalone } from './platform.js';
import { mount, h } from './ui.js';
import { homeView } from './views/home.js';
import { welcomeView } from './views/welcome.js';
import { inAppView, needInAppGuide, homeGuideView } from './views/guides.js';
import { noteFormView } from './views/note-form.js';
import { notesView, noteDetailView, savedView } from './views/notes.js';
import { varietiesView, varietyView, learnView } from './views/varieties.js';
import { glossaryView } from './views/glossary.js';
import { settingsView, backupView, restoreView } from './views/settings.js';
import { receiveView } from './views/receive.js';
import { meetingView } from './views/meeting.js';
import { hostView, hostMeetingView, hostGlassView, hostShareView } from './views/host.js';

const routes = [
  [/^#?\/?$/, () => homeView()],
  [/^#\/welcome$/, () => welcomeView()],
  [/^#\/home-guide(?:\/[\w-]+)?$/, () => homeGuideView()],
  [/^#\/new$/, () => noteFormView(null)],
  [/^#\/new\/m\/(\d{4})\/(\d+)$/, (m) => noteFormView(null, { key: m[1], glass: m[2] })],
  [/^#\/receive$/, () => receiveView()],
  [/^#\/meeting\/(\d{4})$/, (m) => meetingView(m[1])],
  [/^#\/host$/, () => hostView()],
  [/^#\/host\/m\/(\d{4})$/, (m) => hostMeetingView(m[1])],
  [/^#\/host\/glass\/(\d{4})\/(\d+)$/, (m) => hostGlassView(m[1], m[2])],
  [/^#\/host\/share\/(\d{4})$/, (m) => hostShareView(m[1])],
  [/^#\/edit\/([\w-]+)$/, (m) => noteFormView(m[1])],
  [/^#\/notes(?:\/(\w+))?$/, (m) => notesView(m[1])],
  [/^#\/note\/([\w-]+)$/, (m) => noteDetailView(m[1])],
  [/^#\/saved\/([\w-]+)$/, (m) => savedView(m[1])],
  [/^#\/learn$/, () => learnView()],
  [/^#\/varieties$/, () => varietiesView()],
  [/^#\/variety\/(\w+)$/, (m) => varietyView(m[1])],
  [/^#\/glossary$/, () => glossaryView()],
  [/^#\/settings$/, () => settingsView()],
  [/^#\/backup$/, () => backupView()],
  [/^#\/restore$/, () => restoreView()],
];

async function route() {
  const hash = location.hash || '#/';

  // 앱 안 브라우저(당근 채팅 등)에서 열렸으면 기록을 시작하기 전에 기본 브라우저로 안내
  if (needInAppGuide()) { inAppView(hash); return; }
  // 처음 열면 별칭부터
  if (!get('welcomeDone') && hash !== '#/welcome' && !hash.startsWith('#/home-guide') && hash !== '#/restore') {
    location.replace('#/welcome');
    return;
  }

  for (const [re, view] of routes) {
    const m = hash.match(re);
    if (m) {
      try {
        await view(m);
      } catch (e) {
        console.error(e);
        mount(h('main', { class: 'page' }, h('h1', {}, '문제가 생겼어요'), h('p', {}, '처음 화면으로 돌아가 다시 해 주세요.'), h('a', { class: 'btn btn-primary', href: '#/' }, '처음 화면으로')));
      }
      return;
    }
  }
  location.replace('#/');
}

// 화면 이동은 하나씩 차례로 처리한다. 앞 화면이 데이터를 읽는 동안 다른 화면으로 옮기면,
// 늦게 끝난 앞 화면이 새 화면을 덮어쓰는 일이 생기기 때문이다.
// (사용자 답을 기다리는 화면이 뒤를 막지 않도록 한 화면당 최대 2초만 기다린다)
let routing = Promise.resolve();
function queueRoute() {
  routing = routing.then(() => Promise.race([route(), new Promise((r) => setTimeout(r, 2000))])).catch(() => {});
  return routing;
}

async function start() {
  await loadSettings();
  try { await migrateNotes(); } catch (e) { console.warn(e); }
  document.documentElement.dataset.standalone = String(isStandalone());
  window.addEventListener('hashchange', queueRoute);
  await queueRoute();
  registerWorker();
  requestPersist();
}

start();
