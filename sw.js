// 오프라인에서도 앱이 열리도록 파일을 휴대폰에 저장해 두는 일꾼(서비스 워커).
// ▶ PR마다 아래 버전 번호를 올린다. 이 숫자가 바뀌면 참석자 휴대폰에 "새 버전이 있습니다"가 뜬다.
const VERSION = '0.3.0';

// 같은 주소의 다른 앱(tasting-note, manito)과 겹치지 않도록 캐시 이름 앞에 easy-glass를 붙인다.
const CACHE_PREFIX = 'easy-glass-';
const CACHE = CACHE_PREFIX + VERSION;

// 앱을 여는 데 필요한 파일 목록 (경로는 모두 이 파일 기준 상대 경로)
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/backup.js',
  './js/codec.js',
  './js/db.js',
  './js/feedback.js',
  './js/inapp-rules.js',
  './js/labels.js',
  './js/meetings.js',
  './js/note-model.js',
  './js/photos.js',
  './js/platform.js',
  './js/qr.js',
  './js/settings.js',
  './js/share.js',
  './js/ui.js',
  './js/update.js',
  './js/views/glossary.js',
  './js/views/guides.js',
  './js/views/home.js',
  './js/views/host.js',
  './js/views/meeting.js',
  './js/views/note-form.js',
  './js/views/notes.js',
  './js/views/photo-ui.js',
  './js/views/receive.js',
  './js/views/settings.js',
  './js/views/varieties.js',
  './js/views/welcome.js',
  './vendor/qrcode-generator/qrcode.mjs',
  './vendor/jsqr/jsQR.js',
  './data/aromas.json',
  './data/glossary.json',
  './data/help.json',
  './data/varieties.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './img/guide/home-ios.svg',
  './img/guide/home-android.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
  );
  // 새 버전은 기다리지 않고 바로 바꾼다. 옛 버전이 열린 창이 남아 있어도 다음에 여는 화면부터 새 버전이 나온다.
  // (옛 버전에 반복 버그가 있으면 사용자가 '새로고침'을 누를 틈이 없으므로, 기다리게 하면 고친 버전이 영영 안 들어온다.)
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 다른 주소는 다루지 않는다(앱은 다른 주소에 접속하지 않음)

  // 화면 이동 요청은 저장해 둔 index.html로 응답
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match('./index.html');
      if (cached) return cached;
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const res = await fetch(req);
      if (res.ok && url.pathname.startsWith(new URL('./', self.location).pathname)) cache.put(req, res.clone());
      return res;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'offline' });
    }
  })());
});
