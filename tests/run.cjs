// 자동 점검: node tests/run.cjs
// 환경 변수: ONLY=정규식(이름이 맞는 점검만), CHROME_PATH=브라우저 경로(내 크롬으로 돌리기)
// 하위 경로(/easy-glass/)로 로컬 서버를 띄우고, 휴대폰 화면 크기로 주요 기능을 확인한다.
// 시험 데이터는 모두 지어낸 것이다(실명·실제 와인 목록 없음). 와인 이름은 '가상 와인 N'.
const { chromium, devices } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
const APP_VERSION = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
const PHONE = { ...devices['Pixel 7'], deviceScaleFactor: 1 };
const IPHONE = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
// 앱 안 브라우저(웹뷰) 사용자 에이전트 예시. 당근 표시는 확인 전 후보 글자(js/inapp-rules.js)다.
const ANDROID_WV = 'Mozilla/5.0 (Linux; Android 14; SM-S921N Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36';
const IOS_WV = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPHONE_CHROME_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1';
const SAMSUNG_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36';

const results = [];
const external = [];
let browser;

async function startServer(dir, port) {
  const { createServer } = await import(path.join(ROOT, 'tools', 'serve.mjs'));
  const server = createServer(dir);
  await new Promise((r) => server.listen(port, r));
  return server;
}

async function newContext(opts = {}, base) {
  const ctx = await browser.newContext({ ...PHONE, ...opts });
  ctx.on('request', (r) => {
    const u = r.url();
    if (/^https?:/.test(u) && !u.startsWith(base)) external.push(u);
  });
  return ctx;
}

async function watchErrors(page) {
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  return errs;
}

async function onboard(page, base, nick = '포도알') {
  await page.goto(base);
  await page.fill('#nickname', nick);
  await page.getByRole('button', { name: '시작하기' }).click();
  await page.getByRole('heading', { name: '편안하게 와인 한 잔' }).waitFor();
  await page.getByRole('link', { name: '모임 받기' }).waitFor();
}

// 기록 화면에서 저장하고 저장된 기록 id를 돌려준다
async function saveNote(page) {
  await page.locator('#save-note').click();
  await page.getByRole('heading', { name: '저장했어요' }).waitFor();
  return (await page.evaluate(() => location.hash)).replace('#/saved/', '');
}
const allNotes = (page) => page.evaluate(async () => (await import('./js/db.js')).notes.all());
const openFold = (page, id) => page.locator(`#${id} > summary`).click();

async function test(name, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return;
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`✔ ${name}`);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(`✘ ${name}\n   ${e.stack}`);
  }
}

async function waitForController(page) {
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(async () => {
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  });
}

const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => re.test(f) && fs.statSync(path.join(ROOT, f)).isFile());

(async () => {
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  console.log(`브라우저: ${process.env.CHROME_PATH ? `CHROME_PATH=${process.env.CHROME_PATH}` : 'Playwright 기본 Chromium'} ${browser.version()}`);
  const PORT = 8123;
  const base = `http://localhost:${PORT}/easy-glass/`;
  const server = await startServer(ROOT, PORT);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eg-test-'));

  await test('참석자에게 보이는 파일에 쓰지 않기로 한 말과 카카오톡 처리가 없다', async () => {
    const files = ['index.html', 'manifest.webmanifest', ...list('js', /\.js$/), ...list('data', /\.json$/), ...list('docs', /\.(html|svg)$/), ...list('img', /\.svg$/)];
    assert.ok(files.length > 25, String(files.length));
    const words = ['인문학', '수료', '정답', '틀림', '채점', '평가', '카카오', 'kakao'];
    const found = [];
    for (const f of files) {
      const text = fs.readFileSync(path.join(ROOT, f), 'utf8').toLowerCase();
      for (const w of words) if (text.includes(w)) found.push(`${f}: ${w}`);
    }
    assert.deepEqual(found, []);
  });

  await test('하위 경로에서 열리고 이름·아이콘·데이터·서비스 워커 파일이 모두 맞다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.locator('#nickname').waitFor();
    assert.equal(await page.title(), '편안하게 와인 한 잔');
    const st = await page.evaluate(async () => {
      const m = await (await fetch('./manifest.webmanifest')).json();
      const urls = ['./manifest.webmanifest', './sw.js', ...m.icons.map((i) => i.src), './icons/apple-touch-icon.png', './data/aromas.json', './data/varieties.json', './data/glossary.json', './data/help.json'];
      const out = {};
      for (const u of urls) out[u] = (await fetch(u)).status;
      return { out, m, start: new URL(m.start_url, location.href).pathname, scope: new URL(m.scope, location.href).pathname, id: new URL(m.id, location.href).pathname };
    });
    for (const [u, s] of Object.entries(st.out)) assert.equal(s, 200, u);
    assert.equal(st.m.name, '편안하게 와인 한 잔');
    assert.equal(st.m.short_name, '와인 한 잔');
    assert.equal(st.start, '/easy-glass/');
    assert.equal(st.scope, '/easy-glass/');
    assert.equal(st.id, '/easy-glass/');
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const files = [...sw.matchAll(/'\.\/([^']*)'/g)].map((x) => x[1]).filter(Boolean);
    for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), `sw.js 목록의 파일 없음: ${f}`);
    // 앱 파일이 모두 서비스 워커 목록에 있는지(빠지면 인터넷 없이 열리지 않는다)
    for (const f of [...list('js', /\.js$/), ...list('data', /\.json$/)]) assert.ok(files.includes(f.split(path.sep).join('/')), `sw.js 목록에 없음: ${f}`);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('저장 공간 이름(IndexedDB, localStorage, sessionStorage, 캐시, manifest id)이 모두 easy-glass로 시작한다', async () => {
    const ctx = await newContext({ userAgent: ANDROID_WV }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.locator('#stay-inapp').click(); // sessionStorage에 표시를 남기도록 앱 안 브라우저로 연다
    await page.fill('#nickname', '포도알');
    await page.getByRole('button', { name: '시작하기' }).click();
    await page.getByRole('link', { name: '모임 받기' }).waitFor();
    await waitForController(page);
    await page.waitForFunction(async () => (await caches.keys()).length > 0);
    const s = await page.evaluate(async () => ({
      dbs: (await indexedDB.databases()).map((d) => d.name),
      caches: await caches.keys(),
      local: Object.keys(localStorage),
      session: Object.keys(sessionStorage),
      id: (await (await fetch('./manifest.webmanifest')).json()).id,
    }));
    assert.ok(s.dbs.length > 0 && s.caches.length > 0 && s.session.length > 0, JSON.stringify(s));
    for (const n of [...s.dbs, ...s.caches, ...s.local, ...s.session]) assert.match(n, /^easy-glass/, n);
    assert.match(s.id, /^\/easy-glass\//);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('처음 실행: 별칭 하나만 넣으면 바로 처음 화면이고, "모임 받기"가 크게 있다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base + '#/new');
    await page.locator('#nickname').waitFor(); // 무엇을 열어도 별칭부터
    await page.getByRole('button', { name: '시작하기' }).click();
    await page.getByText('별칭을 한 글자 이상').waitFor();
    await page.fill('#nickname', '포도알');
    await page.getByRole('button', { name: '시작하기' }).click();
    await page.getByText('포도알님, 반가워요.').waitFor();
    assert.match(await page.getByRole('link', { name: '모임 받기' }).getAttribute('class'), /btn-xl/);
    assert.equal(await page.getByRole('link', { name: /모임 만들기/ }).isVisible(), false); // 메뉴 안에 있다
    await page.locator('#menu-more > summary').click();
    await page.getByRole('link', { name: /모임 만들기/ }).click();
    await page.getByRole('heading', { name: '모임 만들기' }).waitFor(); // 비밀번호 없이 열린다
    assert.equal(await page.locator('input[type=password]').count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('빈 기록 저장: 아무것도 적지 않아도 묻거나 막지 않고 저장된다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.getByRole('heading', { name: '어떤 와인이었나요?' }).waitFor();
    const id = await saveNote(page);
    const n = (await allNotes(page)).find((x) => x.id === id);
    assert.ok(n, '저장된 기록 없음');
    assert.equal(n.name, ''); assert.equal(n.rating, 0); assert.equal(n.comment, ''); assert.equal(n.color, null);
    assert.deepEqual(dialogs, []);
    await page.goto(base + '#/notes');
    await page.getByText('이름 없는 와인').waitFor();
    await page.getByText('이름 없는 와인').click();
    await page.getByRole('heading', { name: '이름 없는 와인' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: '외관' }).count(), 0); // 빈 항목은 보이지 않는다
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('별점과 소감만으로 저장하고, 기록 보기에 둘만 보인다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.getByRole('radio', { name: '별 4개' }).click();
    await page.fill('#comment', '편하게 마시기 좋았다');
    const id = await saveNote(page);
    const n = (await allNotes(page)).find((x) => x.id === id);
    assert.equal(n.rating, 4); assert.equal(n.comment, '편하게 마시기 좋았다');
    assert.equal(n.acidity, null); assert.deepEqual(n.aromas, []);
    await page.goto(base + `#/note/${id}`);
    await page.getByText('★★★★☆').waitFor();
    await page.getByText('편하게 마시기 좋았다').waitFor();
    for (const t of ['외관', '향', '맛']) assert.equal(await page.getByRole('heading', { name: t, exact: true }).count(), 0, t);
    // 별을 한 번 더 누르면 지워진다
    await page.goto(base + `#/edit/${id}`);
    await page.getByRole('radio', { name: '별 4개' }).click();
    await saveNote(page);
    assert.equal((await allNotes(page)).find((x) => x.id === id).rating, 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('펼쳐서 적기: 라벨 정보는 보이고, 외관·향·맛은 펼쳐서 적고, 화이트는 타닌을 숨긴다. 품종은 자유 입력과 추천 칩', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.getByRole('heading', { name: '어떤 와인이었나요?' }).waitFor();
    // 빈티지·생산자·산지·품종은 접지 않고 보인다
    for (const id of ['#vintage', '#producer', '#region', '#grape-input']) assert.ok(await page.locator(id).isVisible(), id);
    // 외관·향·맛은 접혀 있다
    for (const id of ['fold-look', 'fold-nose', 'fold-taste']) assert.equal(await page.locator(`#${id}`).getAttribute('open'), null, id);
    // 아로마 칩은 1·2·3차로 나뉘어 있다
    await openFold(page, 'fold-nose');
    assert.deepEqual(await page.locator('#fold-nose .aroma-level h3').evaluateAll((els) => els.map((e) => e.firstChild.textContent)), ['1차 향', '2차 향', '3차 향']);
    await page.getByRole('button', { name: '사과', exact: true }).click();
    await page.fill('#wine-name', '가상 와인 화이트');
    await page.getByRole('radio', { name: '레드' }).click();
    await openFold(page, 'fold-taste');
    assert.equal(await page.locator('[data-scale=tannin]').count(), 1);
    await page.getByRole('radio', { name: '화이트' }).click();
    assert.equal(await page.locator('[data-scale=tannin]').count(), 0, '화이트인데 타닌이 보임');
    assert.match(await page.locator('[data-scale=acidity] .field-label').innerText(), /침이 고이나요/); // 권하는 말투
    await page.locator('[data-scale=acidity]').getByRole('radio', { name: '높음', exact: true }).click();
    await page.fill('#vintage', '2021');
    await page.fill('#producer', '가상 양조장');
    await page.fill('#region', '가상 마을');
    await page.locator('#grape-suggest').getByRole('button', { name: '소비뇽 블랑' }).click();
    await page.fill('#grape-input', '가상 품종');
    await page.locator('#grape-input').press('Enter');
    const id = await saveNote(page);
    const n = (await allNotes(page)).find((x) => x.id === id);
    assert.equal(n.color, 'white'); assert.equal(n.acidity, 4); assert.equal(n.tannin, null);
    assert.deepEqual(n.grapes, ['소비뇽 블랑', '가상 품종']);
    assert.deepEqual(n.aromas, ['apple']);
    assert.equal(n.vintage, '2021');
    await page.goto(base + '#/notes/grape');
    await page.getByRole('heading', { name: /가상 품종/ }).waitFor();
    await page.goto(base + '#/notes');
    await page.fill('#search', '가상 마을');
    await page.getByText('가상 와인 화이트').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('품종 카드와 용어집은 "더 알아보기"에서 연다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.locator('#menu-more > summary').click();
    await page.getByRole('link', { name: /더 알아보기/ }).click();
    await page.getByRole('link', { name: '품종 카드' }).click();
    await page.getByRole('link', { name: /샤르도네/ }).click();
    await page.getByRole('heading', { name: '샤르도네' }).waitFor();
    await page.goto(base + '#/learn');
    await page.getByRole('link', { name: '와인 용어집' }).click();
    await page.getByRole('heading', { name: '와인 용어집' }).waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  // ---------- 모임 ----------
  let meetingCodes = null;
  await test('모임: 주최자가 비밀번호 없이 목록을 만들어 QR·코드로 보내고, 참석자가 사진에서 QR을 읽어 잔마다 기록한다. 나중에 공개한 잔은 공개 코드로 이름이 채워진다', async () => {
    const hctx = await newContext({}, base); const host = await hctx.newPage(); const herrs = await watchErrors(host);
    await onboard(host, base, '주최자');
    await host.goto(base + '#/host');
    await host.getByRole('button', { name: '＋ 새 모임 만들기' }).click();
    await host.fill('#m-label', '가상 겨울 모임'); await host.locator('#m-label').dispatchEvent('change');
    const addGlass = async (color, name, { hidden = false, grape = null } = {}) => {
      await host.locator('#add-glass').click();
      await host.locator('#g-name').waitFor();
      await host.getByRole('radio', { name: color }).click();
      await host.fill('#g-name', name); await host.locator('#g-name').dispatchEvent('change');
      if (grape) await host.getByRole('button', { name: grape, exact: true }).click();
      if (hidden) await host.locator('#g-hidden').check();
      await host.locator('#glass-done').click();
      await host.locator('#add-glass').waitFor();
    };
    await addGlass('레드', '가상 와인 1', { grape: '메를로' });
    await addGlass('화이트', '가상 와인 2', { hidden: true });
    await addGlass('스파클링', '가상 와인 3');
    await host.locator('#go-share').click();
    await host.locator('.qr-holder canvas').waitFor();
    const list = await host.locator('#send-list-code').inputValue();
    assert.match(list, /^와인 한 잔 앱 → 모임 받기/);
    assert.ok(!list.includes('가상 와인 2'));
    const qrPng = path.join(tmp, 'list-qr.png');
    fs.writeFileSync(qrPng, Buffer.from((await host.locator('.qr-holder canvas').evaluate((c) => c.toDataURL('image/png'))).split(',')[1], 'base64'));
    await host.locator('#show-reveal').click();
    const reveal = await host.locator('#send-reveal-code').inputValue();
    meetingCodes = { list, reveal };

    const actx = await newContext({}, base); const me = await actx.newPage(); const errs = await watchErrors(me);
    await onboard(me, base);
    await me.getByRole('link', { name: '모임 받기' }).click();
    await me.locator('#qr-photo').setInputFiles(qrPng);
    await me.getByRole('heading', { name: '가상 겨울 모임' }).waitFor();
    assert.deepEqual(await me.locator('.glass-item .glass-title').allInnerTexts(), ['잔 1 · 가상 와인 1', '잔 2', '잔 3 · 가상 와인 3']);
    // 잔 1: 이름·종류·품종이 채워진 채로 열리고, 별점만 남겨 저장
    await me.locator('.glass-item').nth(0).getByRole('link', { name: '기록하기' }).click();
    await me.getByRole('heading', { name: '가상 와인 1 · 레드' }).waitFor();
    assert.equal(await me.locator('#wine-name').count(), 0);
    await me.getByRole('radio', { name: '별 5개' }).click();
    await saveNote(me);
    // 잔 2: 이름 없이 기록(짐작한 품종)
    await me.getByRole('link', { name: '＋ 다음 잔 기록하기' }).click();
    await me.getByRole('heading', { name: /잔 2 \(나중에 공개\)/ }).waitFor();
    await me.locator('#grape-suggest').getByRole('button', { name: '리슬링' }).click();
    await saveNote(me);
    const before = await allNotes(me);
    // 공개 코드
    await me.goto(base + '#/receive');
    await me.fill('#code-input', reveal);
    await me.getByRole('button', { name: '넣기', exact: true }).click();
    await me.getByText('잔 2 · 가상 와인 2').waitFor();
    const notes = await allNotes(me);
    const g2 = notes.find((x) => x.glass === 1);
    assert.deepEqual(notes, before, '공개를 받았는데 기록이 바뀜');
    assert.deepEqual(g2.grapes, ['리슬링']); // 내가 적은 짐작은 그대로
    assert.equal(notes.find((x) => x.glass === 0).rating, 5);
    // 잘못된 코드
    await me.goto(base + '#/receive');
    await me.fill('#code-input', list.slice(0, -6));
    await me.getByRole('button', { name: '넣기', exact: true }).click();
    await me.locator('.error').waitFor();
    assert.deepEqual(herrs, []); assert.deepEqual(errs, []);
    await hctx.close(); await actx.close();
  });

  await test('모임 혼자 기록: 모임 없이 혼자 기록해도 되고, 받은 모임 잔을 혼자 기록 화면에서 고를 수 있다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    assert.equal(await page.getByText('오늘 모임 잔에서 고르기').count(), 0);
    await page.goto(base + '#/receive');
    await page.fill('#code-input', meetingCodes.list);
    await page.getByRole('button', { name: '넣기', exact: true }).click();
    await page.getByRole('heading', { name: '가상 겨울 모임' }).waitFor();
    await page.goto(base + '#/new');
    await page.getByRole('button', { name: '잔 3 · 가상 와인 3' }).click();
    await page.getByRole('heading', { name: '가상 와인 3 · 스파클링' }).waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('QR 한계: 버전 20을 넘는 목록은 QR 없이 코드로 보내라는 안내가 나온다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const key = await page.evaluate(async () => {
      const { hostSave } = await import('./js/meetings.js');
      const glasses = Array.from({ length: 12 }, (_, i) => ({ color: 'red', name: `가상 와인 ${i + 1} 아주 긴 이름 시험용 리저브 셀렉션`, vintage: '2019', producer: '가상 양조장 이름이 꽤 긴 곳', region: '가상 지역', grapes: ['가상 품종 하나', '가상 품종 둘'], hidden: false }));
      await hostSave({ key: '4321', label: '가상 큰 모임', date: '2027-01-08', glasses });
      return '4321';
    });
    await page.goto(base + `#/host/share/${key}`);
    await page.locator('#send-list-too-big').waitFor();
    assert.equal(await page.locator('.qr-holder canvas').count(), 0);
    const code = await page.locator('#send-list-code').inputValue();
    assert.match(code, /EGB/);
    const lim = await page.evaluate(async () => {
      const q = await import('./js/qr.js');
      return { max: q.MAX_QR_VERSION };
    });
    assert.equal(lim.max, 20);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  // ---------- 2단계 (v0.2.0) ----------
  // 지어낸 8잔(측정 조건과 같은 꼴). 실제 와인 목록이 아니다.
  const FAKE8 = [
    ['red', '가상 샤토 몽블루 리저브', ['메를로', '카베르네 소비뇽'], '프랑스 보르도', '2018'],
    ['red', 'Domaine Fictif Vieilles Vignes', ['피노 누아'], '프랑스 부르고뉴', '2020'],
    ['white', '가상 에스테이트 소비뇽 블랑', ['소비뇽 블랑'], '뉴질랜드 말버러', '2022'],
    ['red', 'Tenuta Immaginaria Rosso', ['산지오베제'], '이탈리아 토스카나', '2019'],
    ['sparkling', '가상 브뤼 스파클링', ['샤르도네', '피노 누아'], '프랑스 샹파뉴', 'NV'],
    ['red', 'Bodega Ficticia Crianza', ['템프라니요'], '스페인 리오하', '2017'],
    ['white', '가상 리슬링 카비네트', ['리슬링'], '독일 모젤', '2021'],
    ['red', 'Fake Ridge Shiraz', ['시라/쉬라즈'], '호주 바로사', '2019'],
  ].map(([color, name, grapes, region, vintage]) => ({ color, name, grapes, region, vintage, producer: '' }));
  const SHOTS = process.env.SHOTS ? path.join(ROOT, 'docs', 'screenshots') : null;
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const shot = async (page, name) => { if (SHOTS) await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
  const shotCtx = (opts = {}) => newContext(SHOTS ? { ...opts, deviceScaleFactor: 2 } : opts, base);
  // 주최자 휴대폰에 모임을 바로 넣고 목록·공개 코드를 만든다
  const hostCodes = (page, m, only) => page.evaluate(async ({ m, only }) => {
    const { hostSave } = await import('./js/meetings.js');
    const c = await import('./js/codec.js');
    await hostSave(m);
    return { list: c.toLongCode(c.encodeList(m)), reveal: c.toLongCode(c.encodeReveal(m, only)) };
  }, { m, only });
  const receive = async (page, code) => {
    await page.goto(base + '#/receive');
    await page.fill('#code-input', code);
    await page.getByRole('button', { name: '넣기', exact: true }).click();
    await page.waitForFunction(() => location.hash.startsWith('#/meeting/'));
    await page.locator('#serve-order').waitFor();
  };
  const FORBIDDEN_SHOWN = /인문학|수료|정답|틀림|채점|평가/;

  await test('5단계 저장과 표시: 맛 척도를 5단계로 고르고 저장하면 기록 보기에 5칸 막대와 말로 나온다', async () => {
    const ctx = await shotCtx(); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.fill('#wine-name', '가상 와인 다섯');
    await page.getByRole('radio', { name: '레드' }).click();
    await openFold(page, 'fold-taste');
    const acid = page.locator('[data-scale=acidity]');
    assert.equal(await acid.getByRole('radio').count(), 5);
    await acid.getByRole('radio', { name: '약간 높음' }).click();
    await page.locator('[data-scale=body]').getByRole('radio', { name: '아주 묵직함' }).click();
    await page.locator('[data-scale=tannin]').getByRole('radio', { name: '거의 없음' }).click();
    await shot(page, 'note-form-5-levels');
    const id = await saveNote(page);
    const n = (await allNotes(page)).find((x) => x.id === id);
    assert.equal(n.acidity, 3); assert.equal(n.body, 4); assert.equal(n.tannin, 0); assert.equal(n.v, 2);
    await page.goto(base + `#/note/${id}`);
    await page.getByRole('heading', { name: '가상 와인 다섯' }).waitFor();
    const row = page.locator('.detail-row', { hasText: '산도' });
    assert.match(await row.innerText(), /약간 높음/);
    assert.equal(await row.locator('.scale-bar span').count(), 5);
    assert.equal(await row.locator('.scale-bar span.on').count(), 4);
    assert.match(await page.locator('.detail-row', { hasText: '바디' }).innerText(), /아주 묵직함/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('타닌 숨김: 화이트·스파클링·로제는 타닌을 묻지 않고, 레드는 묻는다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.locator('#save-note').waitFor();
    await openFold(page, 'fold-taste');
    for (const [color, shown] of [['화이트', 0], ['스파클링', 0], ['로제', 0], ['레드', 1]]) {
      await page.getByRole('radio', { name: color, exact: true }).click();
      assert.equal(await page.locator('[data-scale=tannin]').count(), shown, `${color} 타닌`);
    }
    await page.getByRole('radio', { name: '로제', exact: true }).click();
    const id = await saveNote(page);
    assert.equal((await allNotes(page)).find((x) => x.id === id).tannin, null);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('소개 QR 왕복: 주최자가 테마·소개를 넣으면 남은 글자 수가 보이고, 참석자는 QR로 받아 소개 아래 마시는 순서를 본다', async () => {
    const hctx = await shotCtx(); const host = await hctx.newPage(); const herrs = await watchErrors(host);
    await onboard(host, base, '주최자');
    await host.goto(base + '#/host');
    await host.getByRole('button', { name: '＋ 새 모임 만들기' }).click();
    await host.fill('#m-label', '가상 동네 와인 모임'); await host.locator('#m-label').dispatchEvent('change');
    await host.fill('#m-theme', '겨울밤, 구대륙과 신대륙 한 잔씩'); await host.locator('#m-theme').dispatchEvent('change');
    assert.equal(await host.locator('#m-intro').getAttribute('maxlength'), '100');
    assert.equal(await host.locator('#m-intro-left').innerText(), '100자 남았어요');
    const intro = '가볍게 시작해서 묵직하게 마쳐요.\nBring your favorite cheese!\n편하게 오세요.';
    await host.fill('#m-intro', intro);
    assert.equal(await host.locator('#m-intro-left').innerText(), `${100 - intro.length}자 남았어요`);
    await host.locator('#m-intro').dispatchEvent('change');
    for (const [color, name, hidden] of [['레드', '가상 와인 하나', false], ['화이트', '가상 와인 둘', true], ['레드', '가상 와인 셋', false]]) {
      await host.locator('#add-glass').click();
      await host.locator('#g-name').waitFor();
      await host.getByRole('radio', { name: color }).click();
      await host.fill('#g-name', name); await host.locator('#g-name').dispatchEvent('change');
      if (hidden) await host.locator('#g-hidden').check();
      await host.locator('#glass-done').click();
      await host.locator('#add-glass').waitFor();
    }
    await shot(host, 'host-meeting-intro');
    await host.locator('#go-share').click();
    await host.locator('.qr-holder canvas').waitFor();
    await shot(host, 'host-share');
    const png = path.join(tmp, 'intro-qr.png');
    fs.writeFileSync(png, Buffer.from((await host.locator('.qr-holder canvas').evaluate((c) => c.toDataURL('image/png'))).split(',')[1], 'base64'));

    const actx = await shotCtx(); const me = await actx.newPage(); const errs = await watchErrors(me);
    await onboard(me, base);
    await me.goto(base + '#/receive');
    await me.locator('#qr-photo').setInputFiles(png);
    await me.getByRole('heading', { name: '가상 동네 와인 모임' }).waitFor();
    assert.equal(await me.locator('.meeting-theme').innerText(), '겨울밤, 구대륙과 신대륙 한 잔씩');
    assert.equal(await me.locator('.meeting-intro-text').evaluate((e) => e.textContent), intro);
    // 소개가 마시는 순서보다 위에
    const order = await me.evaluate(() => document.querySelector('#meeting-intro').compareDocumentPosition(document.querySelector('#serve-order')) & Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(order);
    assert.deepEqual(await me.locator('#serve-order .glass-title').allInnerTexts(), ['잔 1 · 가상 와인 하나', '잔 2', '잔 3 · 가상 와인 셋']);
    assert.ok(!(await me.locator('#serve-order').innerText()).includes('가상 와인 둘'));
    await shot(me, 'attendee-meeting-intro');
    assert.deepEqual(herrs, []); assert.deepEqual(errs, []);
    await hctx.close(); await actx.close();
  });

  await test('QR 한계: 측정 조건(지어낸 8잔+테마+소개 100자)은 오류 정정 L, 버전 20 안의 QR로 나가고, 넘으면 코드로 보내라는 안내가 나온다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base, '주최자');
    const ko = '오늘은 가볍게 시작해 묵직하게 마칩니다 치즈를 가져오셔도 좋아요 ';
    const intro = ko.repeat(4).slice(0, 100);
    const m = { key: '2468', label: '가상 동네 와인 모임', date: '2027-01-08', theme: '겨울밤, 구대륙과 신대륙 한 잔씩', intro, glasses: FAKE8.map((g) => ({ ...g, hidden: false })) };
    const info = await page.evaluate(async (m) => {
      const c = await import('./js/codec.js'); const q = await import('./js/qr.js');
      const t = c.encodeList(m);
      return { bytes: new TextEncoder().encode(t).length, fits: q.fitsQr(t), max: q.MAX_QR_VERSION, introMax: c.INTRO_MAX };
    }, m);
    assert.equal(info.max, 20); assert.equal(info.introMax, 100); assert.ok(info.fits, `${info.bytes}바이트`);
    assert.ok(info.bytes <= 858, `${info.bytes}바이트`); // 버전 20, 오류 정정 L의 바이트 칸
    await hostCodes(page, m, null);
    await page.goto(base + '#/host/share/2468');
    await page.locator('.qr-holder canvas').waitFor();
    assert.ok(Number(await page.locator('.qr-holder').getAttribute('data-qr-version')) <= 20);
    // 잔 이름을 길게 하면 넘친다
    const big = { ...m, key: '2469', glasses: m.glasses.map((g) => ({ ...g, producer: '가상 양조장 이름이 꽤 긴 곳 리저브 셀렉션' })) };
    await hostCodes(page, big, null);
    await page.goto(base + '#/host/share/2469');
    await page.locator('#send-list-too-big').waitFor();
    assert.match(await page.locator('#send-list-too-big').innerText(), /코드를 복사해/);
    assert.equal(await page.locator('.qr-holder canvas').count(), 0);
    assert.match(await page.locator('#send-list-code').inputValue(), /EGB/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('블라인드 공개 전후 화면: 공개 전에는 잔 번호만, 일부만 공개하면 그 잔만 이름이 나오고, 기록 보기에 내 짐작과 실제가 나란히 보인다', async () => {
    const hctx = await newContext({}, base); const host = await hctx.newPage(); const herrs = await watchErrors(host);
    await onboard(host, base, '주최자');
    const m = { key: '1357', label: '가상 블라인드 모임', date: '2027-01-08', theme: '', intro: '', glasses: FAKE8.slice(0, 4).map((g, i) => ({ ...g, hidden: i >= 1 && i <= 2 })) };
    await hostCodes(host, m, null);
    await host.goto(base + '#/host/share/1357');
    await host.locator('#reveal-picks input').first().waitFor();
    assert.equal(await host.locator('#reveal-picks input').count(), 2);
    await host.locator('#reveal-picks input[data-glass="2"]').uncheck(); // 잔 2만 먼저
    await host.locator('#show-reveal').click();
    const reveal1 = await host.locator('#send-reveal-code').inputValue();
    await host.locator('#reveal-picks input[data-glass="1"]').uncheck();
    await host.locator('#reveal-picks input[data-glass="2"]').check();
    await host.locator('#show-reveal').click();
    const reveal2 = await host.locator('#send-reveal-code').inputValue();
    const list = await host.locator('#send-list-code').inputValue();
    for (const name of [m.glasses[1].name, m.glasses[2].name]) assert.ok(!list.includes(name));

    const actx = await shotCtx(); const me = await actx.newPage(); const errs = await watchErrors(me);
    await onboard(me, base);
    await receive(me, list);
    await me.getByRole('heading', { name: '가상 블라인드 모임' }).waitFor();
    assert.deepEqual(await me.locator('#serve-order .glass-title').allInnerTexts(), ['잔 1 · 가상 샤토 몽블루 리저브', '잔 2', '잔 3', '잔 4 · Tenuta Immaginaria Rosso']);
    await me.locator('.glass-item').nth(1).getByRole('link', { name: '기록하기' }).click();
    await me.locator('#blind-hint').waitFor();
    await me.fill('#region', '가상 짐작 산지');
    await me.locator('#grape-suggest').getByRole('button', { name: '피노 누아' }).click();
    await me.getByRole('radio', { name: '별 4개' }).click();
    const id = await saveNote(me);
    await me.goto(base + `#/note/${id}`);
    await me.locator('#blind-before').waitFor();
    await me.getByRole('heading', { name: '잔 2 (나중에 공개)' }).waitFor();
    await shot(me, 'blind-before');
    await receive(me, reveal1);
    await me.getByText('잔 2 · Domaine Fictif Vieilles Vignes').waitFor();
    assert.deepEqual(await me.locator('#serve-order .glass-title').allInnerTexts(), ['잔 1 · 가상 샤토 몽블루 리저브', '잔 2 · Domaine Fictif Vieilles Vignes', '잔 3', '잔 4 · Tenuta Immaginaria Rosso']);
    await me.getByRole('link', { name: '공개 QR·코드 받기' }).waitFor(); // 잔 3이 아직 남음
    await shot(me, 'attendee-meeting-partial-reveal');
    await me.goto(base + `#/note/${id}`);
    await me.locator('#blind-after').waitFor();
    await me.getByRole('heading', { name: 'Domaine Fictif Vieilles Vignes' }).waitFor();
    const table = await me.locator('table.compare').innerText();
    assert.match(table, /내가 짐작한 것/); assert.match(table, /가상 짐작 산지/); assert.match(table, /프랑스 부르고뉴/); assert.match(table, /피노 누아/);
    assert.ok(!FORBIDDEN_SHOWN.test(await me.locator('main').innerText()));
    await shot(me, 'blind-after');
    await receive(me, reveal2);
    await me.getByText('잔 3 · 가상 에스테이트 소비뇽 블랑').waitFor();
    assert.equal(await me.getByRole('link', { name: '공개 QR·코드 받기' }).count(), 0);
    assert.deepEqual(herrs, []); assert.deepEqual(errs, []);
    await hctx.close(); await actx.close();
  });

  await test('공개 QR을 받아도 써 둔 기록은 하나도 바뀌지 않는다(목록을 다시 받아도 그대로)', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const m = { key: '9753', label: '가상 그대로 모임', date: '2027-01-08', glasses: FAKE8.slice(0, 3).map((g) => ({ ...g, hidden: true })) };
    const codes = await hostCodes(page, m, null);
    await receive(page, codes.list);
    for (let i = 0; i < 3; i++) {
      await page.goto(base + `#/new/m/9753/${i}`);
      await page.locator('#save-note').waitFor();
      await page.getByRole('radio', { name: `별 ${i + 2}개` }).click();
      await page.fill('#comment', `가상 소감 ${i + 1}`);
      await page.fill('#vintage', '2015');
      await page.fill('#region', `짐작 산지 ${i + 1}`);
      await saveNote(page);
    }
    const raw = () => page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('easy-glass');
      r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => { res(q.result.sort((a, b) => a.glass - b.glass)); r.result.close(); }; };
    }));
    const before = await raw();
    assert.equal(before.length, 3);
    await receive(page, codes.reveal);
    await page.getByText('잔 1 · 가상 샤토 몽블루 리저브').waitFor();
    assert.deepEqual(await raw(), before);
    await receive(page, codes.list);
    await page.getByText('잔 1 · 가상 샤토 몽블루 리저브').waitFor(); // 공개된 잔은 다시 받아도 공개된 채
    assert.deepEqual(await raw(), before);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('결과 카드: 별칭·모임 이름·날짜·테마와 잔마다 별점·소감, ♥ 오늘의 한 잔이 들어간 이미지를 만들어 내려받는다. 한글이 깨지지 않는다', async () => {
    const ctx = await shotCtx({ acceptDownloads: true }); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base, '포도알');
    const m = { key: '8642', label: '가상 동네 와인 모임', date: '2027-01-08', theme: '겨울밤, 구대륙과 신대륙 한 잔씩', intro: '', glasses: FAKE8.slice(0, 4).map((g, i) => ({ ...g, hidden: i === 3 })) };
    const codes = await hostCodes(page, m, null);
    await receive(page, codes.list);
    const rates = [3, 5, 4, 2];
    for (let i = 0; i < 4; i++) {
      await page.goto(base + `#/new/m/8642/${i}`);
      await page.locator('#save-note').waitFor();
      await page.getByRole('radio', { name: `별 ${rates[i]}개` }).click();
      if (i !== 2) await page.fill('#comment', ['과일 향이 산뜻했어요', '부드럽고 오래 남아요', '', '다음에 또 마셔 보고 싶어요'][i]);
      await saveNote(page);
    }
    await page.goto(base + '#/meeting/8642');
    await page.locator('#make-result').waitFor();
    // ♥를 고르지 않으면 별점이 가장 높은 잔(잔 2)
    const fav = await page.evaluate(async () => {
      const mm = await import('./js/meetings.js');
      const meet = await mm.getMeeting('8642');
      return mm.favoriteIndex(mm.notesByGlass(meet, await mm.meetingNotes('8642')));
    });
    assert.equal(fav, 1);
    await page.getByRole('button', { name: '잔 3 오늘의 한 잔으로 고르기' }).click();
    await page.locator('.fav-btn.on').waitFor();
    assert.equal(await page.locator('.fav-btn.on').count(), 1);
    await page.locator('#make-result').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '결과 카드 내려받기' }).click()]);
    assert.match(dl.suggestedFilename(), /^easy-glass-result-\d{8}\.png$/);
    const file = path.join(tmp, dl.suggestedFilename());
    await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    assert.equal(buf.slice(1, 4).toString(), 'PNG');
    assert.equal(buf.readUInt32BE(16), 1080);
    // 카드에 그린 글: 그리는 명령을 가로채어 확인(가격·회비 없음)
    const drawn = await page.evaluate(async () => {
      const texts = [];
      const orig = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (s, ...a) { texts.push(String(s)); return orig.call(this, s, ...a); };
      const { resultCard } = await import('./js/share.js');
      const blob = await resultCard({ nickname: '포도알', label: '가상 동네 와인 모임', date: '2027-01-08', theme: '겨울밤, 구대륙과 신대륙 한 잔씩', rows: [{ glass: '잔 1', name: '가상 와인', color: 'red', rating: 4, comment: '가상 소감', fav: true }] });
      CanvasRenderingContext2D.prototype.fillText = orig;
      return { texts, size: blob.size };
    });
    const all = drawn.texts.join('\n');
    for (const want of ['가상 동네 와인 모임', '포도알님의 기록', '겨울밤, 구대륙과 신대륙 한 잔씩', '♥ 오늘의 한 잔', '가상 소감', '2027']) assert.ok(all.includes(want), want);
    assert.ok(!/가격|회비|원\b|₩/.test(all));
    assert.ok(!FORBIDDEN_SHOWN.test(all));
    // 한글이 네모(□)로 깨지지 않는지: 기기 글꼴로 '가'와 '□' 모양이 다른지 본다
    const glyph = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 80; c.height = 80; const x = c.getContext('2d');
      const sig = (ch) => { x.clearRect(0, 0, 80, 80); x.font = '700 60px -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif'; x.fillText(ch, 5, 65); return Array.from(x.getImageData(0, 0, 80, 80).data).join(','); };
      return { ga: sig('가'), na: sig('나'), tofu: sig('\uFFFF') };
    });
    assert.notEqual(glyph.ga, glyph.na); assert.notEqual(glyph.ga, glyph.tofu);
    if (SHOTS) fs.copyFileSync(file, path.join(SHOTS, 'result-card.png'));
    await shot(page, 'attendee-result-card');
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('0.1.0 기록 변환: 3단계(낮음·중간·높음) 기록은 앱을 열 때 한 번 1·3·5단계로 바뀌고, 0.1.0에서 내보낸 파일도 바꿔서 되살린다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const old = (id, name, extra) => ({ id, name, date: '2026-12-20', color: 'red', rating: 4, comment: '', createdAt: 1, updatedAt: 1766000000000, depth: 0, noseIntensity: 1, sweetness: 0, acidity: 2, tannin: 1, alcohol: 2, body: 1, finish: 2, grapes: [], aromas: [], aromaCustom: [], ...extra });
    // v0.1.0이 남긴 그대로(형식 표시 v 없음) 넣는다
    await page.evaluate((rec) => new Promise((res) => {
      const r = indexedDB.open('easy-glass');
      r.onsuccess = () => { const t = r.result.transaction('notes', 'readwrite'); t.objectStore('notes').put(rec); t.oncomplete = () => { r.result.close(); res(); }; };
    }), old('old-1', '가상 옛 기록'));
    await page.reload();
    await page.getByRole('link', { name: '모임 받기' }).waitFor();
    const raw = await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('easy-glass');
      r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').get('old-1'); q.onsuccess = () => { res(q.result); r.result.close(); }; };
    }));
    assert.equal(raw.v, 2);
    assert.deepEqual([raw.depth, raw.noseIntensity, raw.sweetness, raw.acidity, raw.tannin, raw.alcohol, raw.body, raw.finish], [0, 2, 0, 4, 2, 4, 2, 4]);
    assert.equal(raw.updatedAt, 1766000000000);
    await page.goto(base + '#/note/old-1');
    assert.match(await page.locator('.detail-row', { hasText: '산도' }).innerText(), /높음/);
    assert.match(await page.locator('.detail-row', { hasText: '바디' }).innerText(), /중간/);
    // 다시 열어도 또 바뀌지 않는다
    await page.reload();
    await page.locator('.detail-row', { hasText: '산도' }).waitFor();
    assert.equal((await allNotes(page)).find((x) => x.id === 'old-1').acidity, 4);
    // 0.1.0 보관 파일(형식 1)
    const file = path.join(tmp, 'easy-glass-backup-v010.txt');
    fs.writeFileSync(file, JSON.stringify({ kind: 'easy-glass-backup', format: 1, exportedAt: '2026-12-20T00:00:00Z', nickname: '포도알', notes: [old('old-2', '가상 파일 기록', { acidity: 0, body: 2 })], meetings: [], hostMeetings: [] }));
    await page.goto(base + '#/restore');
    await page.locator('#restore-file').setInputFiles(file);
    await page.locator('#restore-result').waitFor();
    const n2 = (await allNotes(page)).find((x) => x.id === 'old-2');
    assert.equal(n2.acidity, 0); assert.equal(n2.body, 4); assert.equal(n2.tannin, 2);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  // ---------- 3단계 (v0.3.0): 사진 ----------
  // 시험용 사진은 여기서 그린다(지어낸 라벨과 병). 실제 사진은 저장소에 넣지 않는다.
  const imgPage = await (await browser.newContext()).newPage();
  await imgPage.setContent('<html><body></body></html>');
  // kind: label(가상 라벨) | bottle(가상 병 사진). 잔무늬를 넣어 카메라 사진처럼 압축이 덜 되게 한다.
  const makeImage = async ({ w = 1600, h = 2400, kind = 'label', text = '가상 와인', hue = 30, mark = false, noise = 18, quality = 0.92 } = {}) => {
    const b64 = await imgPage.evaluate(({ w, h, kind, text, hue, mark, noise, quality }) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${hue},40%,82%)`); g.addColorStop(1, `hsl(${hue + 40},35%,55%)`);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      const s = Math.min(w, h);
      if (kind === 'label') {
        x.fillStyle = '#fbf6e9'; x.fillRect(w * 0.15, h * 0.2, w * 0.7, h * 0.6);
        x.strokeStyle = '#6b4b2a'; x.lineWidth = s * 0.01; x.strokeRect(w * 0.18, h * 0.23, w * 0.64, h * 0.54);
        x.fillStyle = '#3b2a1a'; x.textAlign = 'center';
        x.font = `700 ${s * 0.09}px sans-serif`; x.fillText(text, w / 2, h * 0.45);
        x.font = `400 ${s * 0.05}px sans-serif`; x.fillText('FICTIONAL ESTATE 2020', w / 2, h * 0.55);
      } else {
        for (let i = 0; i < 4; i++) {
          const bx = w * (0.12 + i * 0.2);
          x.fillStyle = ['#2f4a2a', '#5a1a24', '#c9b46a', '#3a2a40'][i];
          x.fillRect(bx, h * 0.35, w * 0.12, h * 0.55); x.fillRect(bx + w * 0.04, h * 0.15, w * 0.04, h * 0.2);
          x.fillStyle = '#f5efe0'; x.fillRect(bx + w * 0.01, h * 0.55, w * 0.1, h * 0.15);
        }
      }
      if (noise) {
        const d = x.getImageData(0, 0, w, h); let r = 12345;
        for (let i = 0; i < d.data.length; i += 4) { r = (r * 1103515245 + 12345) & 0x7fffffff; const n = (r % (noise * 2)) - noise; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
        x.putImageData(d, 0, 0);
      }
      if (mark) { x.fillStyle = '#ff0000'; x.fillRect(0, 0, w * 0.15, h * 0.15); }
      return c.toDataURL('image/jpeg', quality).split(',')[1];
    }, { w, h, kind, text, hue, mark, noise, quality });
    return Buffer.from(b64, 'base64');
  };
  // JPEG 맨 앞에 EXIF(방향, 촬영 위치)를 넣는다
  const addExif = (jpg, orientation = 6) => {
    const ifd0 = 8, gpsAt = ifd0 + 2 + 2 * 12 + 4, ratAt = gpsAt + 2 + 2 * 12 + 4;
    const t = Buffer.alloc(ratAt + 24);
    t.write('MM', 0, 'ascii'); t.writeUInt16BE(42, 2); t.writeUInt32BE(ifd0, 4);
    t.writeUInt16BE(2, ifd0);
    let p = ifd0 + 2;
    t.writeUInt16BE(0x0112, p); t.writeUInt16BE(3, p + 2); t.writeUInt32BE(1, p + 4); t.writeUInt16BE(orientation, p + 8); p += 12;
    t.writeUInt16BE(0x8825, p); t.writeUInt16BE(4, p + 2); t.writeUInt32BE(1, p + 4); t.writeUInt32BE(gpsAt, p + 8); p += 12;
    t.writeUInt32BE(0, p);
    t.writeUInt16BE(2, gpsAt); p = gpsAt + 2;
    t.writeUInt16BE(0x0001, p); t.writeUInt16BE(2, p + 2); t.writeUInt32BE(2, p + 4); t.write('N\0', p + 8, 'ascii'); p += 12;
    t.writeUInt16BE(0x0002, p); t.writeUInt16BE(5, p + 2); t.writeUInt32BE(3, p + 4); t.writeUInt32BE(ratAt, p + 8); p += 12;
    t.writeUInt32BE(0, p);
    [[37, 1], [33, 1], [0, 1]].forEach(([a, b], i) => { t.writeUInt32BE(a, ratAt + i * 8); t.writeUInt32BE(b, ratAt + i * 8 + 4); });
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), t]);
    const seg = Buffer.alloc(4); seg.writeUInt16BE(0xffe1, 0); seg.writeUInt16BE(body.length + 2, 2);
    // SOI 다음, 원래의 APP0(JFIF) 앞에
    return Buffer.concat([jpg.slice(0, 2), seg, body, jpg.slice(2)]);
  };
  // JPEG 머리 부분에서 APP1(EXIF) 조각을 찾는다
  const exifSegments = (buf) => {
    const found = []; let i = 2;
    while (i + 4 < buf.length && buf[i] === 0xff) {
      const m = buf[i + 1]; if (m === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (m === 0xe1) found.push(buf.slice(i + 4, i + 10).toString('binary'));
      i += 2 + len;
    }
    return found;
  };
  const imgFile = async (name, opts, exif = null) => {
    let b = await makeImage(opts); if (exif) b = addExif(b, exif);
    const f = path.join(tmp, name); fs.writeFileSync(f, b); return f;
  };
  // 저장된 사진 원본(Blob)을 꺼낸다
  const storedPhotos = (page) => page.evaluate(async () => {
    const { allPhotos } = await import('./js/photos.js');
    const list = await allPhotos();
    return Promise.all(list.map(async (p) => ({ id: p.id, owner: p.owner, slot: p.slot, w: p.w, h: p.h, type: p.blob.type, size: p.blob.size, b64: btoa(String.fromCharCode(...new Uint8Array(await p.blob.arrayBuffer()).slice(0, 4096))) })));
  });
  const LABEL_A = await imgFile('label-a.jpg', { text: '가상 와인 앞' });
  const LABEL_B = await imgFile('label-b.jpg', { text: '가상 뒤 라벨', hue: 200 });
  const LABEL_C = await imgFile('label-c.jpg', { text: '가상 와인 새 앞', hue: 120, w: 2400, h: 1600 });

  await test('라벨 사진: 앞 라벨을 붙이면 뒤 라벨 칸이 나오고, 바꾸기·지우기가 되며, 목록 썸네일·크게 보기가 되고, 기록을 지우면 사진도 지워진다', async () => {
    const ctx = await shotCtx(); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.fill('#wine-name', '가상 와인 사진');
    await page.getByRole('radio', { name: '별 4개' }).click();
    assert.equal(await page.locator('#photo-front-file').getAttribute('capture'), null); // 카메라만 열리지 않게
    assert.equal(await page.locator('#photo-front-file').getAttribute('accept'), 'image/*');
    assert.equal(await page.locator('#photo-back-add').count(), 0);
    await page.locator('#photo-front-file').setInputFiles(LABEL_A);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await page.locator('#photo-back-add').waitFor();
    assert.match(await page.locator('#label-photos').innerText(), /라이브 텍스트/);
    await page.locator('#photo-back-file').setInputFiles(LABEL_B);
    await page.locator('#photo-back .photo-thumb').waitFor();
    await shot(page, 'note-form-label-photos');
    const id = await saveNote(page);
    let ps = await storedPhotos(page);
    assert.deepEqual(ps.map((p) => p.slot).sort(), ['back', 'front']);
    assert.ok(ps.every((p) => p.owner === `note:${id}` && p.type === 'image/jpeg'));
    // 목록 썸네일
    await page.goto(base + '#/notes');
    await page.locator('.note-item .note-thumb').first().waitFor();
    await shot(page, 'notes-list-thumbs');
    // 기록 보기: 크게 보고 넘기기
    await page.goto(base + `#/note/${id}`);
    await page.locator('#note-photos .photo-thumb').nth(1).waitFor();
    await page.locator('#note-photos .photo-thumb-btn').first().click();
    await page.locator('#photo-viewer img').waitFor();
    assert.match(await page.locator('.viewer-cap').innerText(), /앞 라벨 \(1\/2\)/);
    await page.locator('#viewer-next').click();
    assert.match(await page.locator('.viewer-cap').innerText(), /뒤 라벨 \(2\/2\)/);
    await shot(page, 'note-photo-viewer');
    await page.locator('#viewer-close').click();
    // 바꾸기와 지우기
    const frontBefore = ps.find((p) => p.slot === 'front');
    await page.goto(base + `#/edit/${id}`);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await page.locator('#photo-front-file').setInputFiles(LABEL_C);
    await page.waitForFunction(() => document.querySelector('#photo-front .photo-thumb'));
    await page.locator('#photo-back-remove').click();
    await page.locator('#photo-back-add').waitFor();
    await saveNote(page);
    ps = await storedPhotos(page);
    assert.deepEqual(ps.map((p) => p.slot), ['front']);
    assert.notEqual(ps[0].b64, frontBefore.b64);
    assert.ok(ps[0].w > ps[0].h); // 가로 사진으로 바뀜
    // 앞만 지우면 뒤 칸은 사라지지 않게(사진이 없으면 붙이기만)
    await page.goto(base + `#/edit/${id}`);
    await page.locator('#photo-front-remove').click();
    await page.locator('#photo-front-add').waitFor();
    assert.equal(await page.locator('#photo-back-add').count(), 0);
    await page.locator('#photo-front-file').setInputFiles(LABEL_A);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await saveNote(page);
    // 기록을 지우면 사진도
    await page.goto(base + `#/note/${id}`);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '지우기' }).click();
    await page.waitForFunction(() => location.hash === '#/notes');
    assert.deepEqual(await storedPhotos(page), []);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('사진 처리: 다시 그려 저장한 사진은 EXIF(촬영 위치 포함)가 없고, 긴 변 1280 이하이며, 휴대폰 방향대로 선다. 평균 크기를 잰다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    // 원본: 가로 2400×1600에 방향 6(시계 방향 90도 돌려 보기)과 GPS. 왼쪽 위에 빨간 표시
    const src = await imgFile('exif.jpg', { w: 2400, h: 1600, mark: true, text: '가상 방향 시험' }, 6);
    assert.ok(exifSegments(fs.readFileSync(src)).some((s) => s.startsWith('Exif')));
    await page.goto(base + '#/new');
    await page.locator('#photo-front-file').setInputFiles(src);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await saveNote(page);
    const [p] = await storedPhotos(page);
    assert.equal(p.type, 'image/jpeg');
    assert.ok(Math.max(p.w, p.h) <= 1280, `${p.w}×${p.h}`);
    assert.equal(p.h, 1280); assert.ok(p.w < p.h, '방향이 반영되지 않음');
    const head = Buffer.from(p.b64, 'base64');
    assert.deepEqual(exifSegments(head), []);
    assert.ok(!head.includes(Buffer.from('Exif')) && !head.includes(Buffer.from('MM\0*')));
    // 빨간 표시가 돌린 뒤 자리(오른쪽 위)에 있는지
    const corner = await page.evaluate(async () => {
      const { allPhotos } = await import('./js/photos.js');
      const [r] = await allPhotos(); const bm = await createImageBitmap(r.blob);
      const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const x = c.getContext('2d'); x.drawImage(bm, 0, 0);
      const at = (px, py) => Array.from(x.getImageData(px, py, 1, 1).data.slice(0, 3));
      return { tr: at(bm.width - 10, 10), tl: at(10, 10) };
    });
    assert.ok(corner.tr[0] > 200 && corner.tr[1] < 80, `오른쪽 위 ${corner.tr}`);
    assert.ok(!(corner.tl[0] > 200 && corner.tl[1] < 80), `왼쪽 위 ${corner.tl}`);
    // 평균 크기: 휴대폰 카메라 크기(4032×3024, 세로·가로)의 잔무늬 사진 6장
    const sizes = [];
    for (let i = 0; i < 6; i++) {
      const f = await imgFile(`avg-${i}.jpg`, i % 2 ? { w: 3024, h: 4032, text: `가상 와인 ${i}`, hue: i * 50 } : { w: 4032, h: 3024, kind: 'bottle', hue: i * 50 });
      sizes.push(await page.evaluate(async (b64) => {
        const { processImage } = await import('./js/photos.js');
        const bin = atob(b64); const u = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const r = await processImage(new File([u], 'a.jpg', { type: 'image/jpeg' }));
        return r.blob.size;
      }, fs.readFileSync(f).toString('base64')));
    }
    const avg = Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 1024);
    console.log(`   사진 평균 크기(1280px, 품질 0.8, 시험 그림 6장): ${avg}KB (${sizes.map((s) => Math.round(s / 1024)).join(', ')}KB)`);
    fs.writeFileSync(path.join(tmp, 'photo-sizes.json'), JSON.stringify({ avgKB: avg, sizes }));
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('사진 저장 실패: 저장 공간이 부족해 사진 저장이 실패해도 기록은 저장되고 "사진을 저장하지 못했어요"가 뜬다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    await page.fill('#wine-name', '가상 와인 공간 부족');
    await page.locator('#photo-front-file').setInputFiles(LABEL_A);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await page.evaluate(() => {
      const orig = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (v, ...a) {
        if (this.name === 'photos') throw new DOMException('가상 공간 부족', 'QuotaExceededError');
        return orig.call(this, v, ...a);
      };
    });
    await saveNote(page);
    await page.getByText('사진을 저장하지 못했어요').waitFor();
    assert.ok((await allNotes(page)).some((n) => n.name === '가상 와인 공간 부족'));
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('블라인드 잔: 공개 전에는 라벨 사진을 붙일 수 없고, 공개된 뒤에는 붙일 수 있다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const m = { key: '5151', label: '가상 사진 블라인드', date: '2027-01-08', glasses: FAKE8.slice(0, 2).map((g, i) => ({ ...g, hidden: i === 1 })) };
    const codes = await hostCodes(page, m, null);
    await receive(page, codes.list);
    await page.goto(base + '#/new/m/5151/1');
    await page.locator('#photo-blind').waitFor();
    assert.equal(await page.locator('#photo-front-file').count(), 0);
    await page.getByRole('radio', { name: '별 3개' }).click();
    const id = await saveNote(page);
    await receive(page, codes.reveal);
    await page.goto(base + `#/edit/${id}`);
    await page.locator('#photo-front-add').waitFor();
    assert.equal(await page.locator('#photo-blind').count(), 0);
    await page.locator('#photo-front-file').setInputFiles(LABEL_A);
    await page.locator('#photo-front .photo-thumb').waitFor();
    await saveNote(page);
    assert.equal((await storedPhotos(page)).filter((p) => p.owner === `note:${id}`).length, 1);
    // 모임 코드에는 사진이 들어가지 않는다
    assert.ok(codes.list.length < 2000 && codes.reveal.length < 2000);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('0.2.0 호환: 사진 저장소가 없던 데이터베이스(버전 1)의 기록과 모임이 사진 없이 그대로 읽힌다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage();
    await page.goto(base + 'manifest.webmanifest'); // 앱이 열리기 전, 같은 주소에서 옛 데이터베이스를 만든다
    await page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('easy-glass', 1);
      r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('notes', { keyPath: 'id' }).createIndex('date', 'date'); db.createObjectStore('meta', { keyPath: 'key' }); };
      r.onsuccess = () => {
        const t = r.result.transaction(['notes', 'meta'], 'readwrite');
        t.objectStore('notes').put({ id: 'v020-1', v: 2, name: '가상 0.2.0 기록', date: '2027-01-08', color: 'red', rating: 5, comment: '가상 소감', acidity: 3, meetingKey: '7070', glass: 0, createdAt: 1, updatedAt: 2, grapes: [], aromas: [], aromaCustom: [] });
        t.objectStore('meta').put({ key: 'meetings', value: [{ key: '7070', label: '가상 0.2.0 모임', date: '2027-01-08', theme: '가상 테마', intro: '', glasses: [{ color: 'red', hidden: false, name: '가상 0.2.0 기록' }], receivedAt: 1 }] });
        t.oncomplete = () => { r.result.close(); res(); }; t.onerror = () => rej(t.error);
      };
    }));
    const errs = await watchErrors(page);
    await onboard(page, base);
    const ver = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('easy-glass'); r.onsuccess = () => { res({ v: r.result.version, stores: [...r.result.objectStoreNames] }); r.result.close(); }; }));
    assert.equal(ver.v, 2); assert.deepEqual(ver.stores.sort(), ['meta', 'notes', 'photos']);
    await page.goto(base + '#/note/v020-1');
    await page.getByRole('heading', { name: '가상 0.2.0 기록' }).waitFor();
    assert.equal(await page.locator('#note-photos').count(), 0);
    assert.match(await page.locator('.detail-row', { hasText: '산도' }).innerText(), /약간 높음/);
    await page.goto(base + '#/meeting/7070');
    await page.getByRole('heading', { name: '가상 0.2.0 모임' }).waitFor();
    await page.goto(base + '#/notes');
    await page.getByText('가상 0.2.0 기록').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  // 모임과 잔 기록, 라벨 사진을 바로 넣는다. photos: { 잔 번호: { front?: 파일, back?: 파일 } }
  const BOTTLES = await imgFile('bottles.jpg', { w: 2400, h: 1600, kind: 'bottle', hue: 20 });
  const seedMeeting = async (page, m, ratings, photos = {}, favAt = -1) => {
    const codes = await hostCodes(page, m, null);
    await receive(page, codes.list);
    const files = {};
    for (const [i, slots] of Object.entries(photos)) for (const [slot, f] of Object.entries(slots)) files[`${i}:${slot}`] = fs.readFileSync(f).toString('base64');
    const ids = await page.evaluate(async ({ key, ratings, files, favAt }) => {
      const { notes, newId } = await import('./js/db.js');
      const { emptyNote, normalizeNote } = await import('./js/note-model.js');
      const ph = await import('./js/photos.js');
      const ids = [];
      for (let i = 0; i < ratings.length; i++) {
        if (ratings[i] == null) { ids.push(null); continue; }
        const id = newId();
        await notes.put(normalizeNote({ ...emptyNote(), id, meetingKey: key, glass: i, name: `잔 ${i + 1}`, rating: ratings[i], fav: i === favAt, createdAt: Date.now(), updatedAt: Date.now() }));
        for (const slot of ['front', 'back']) {
          const b64 = files[`${i}:${slot}`];
          if (!b64) continue;
          const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          await ph.putPhoto(ph.noteOwner(id), slot, await ph.processImage(new File([u], 'a.jpg', { type: 'image/jpeg' })));
        }
        ids.push(id);
      }
      return ids;
    }, { key: m.key, ratings, files, favAt });
    await page.goto(base + '#/notes'); // 같은 주소로 다시 가면 화면이 새로 그려지지 않으므로 한 번 비켜 둔다
    await page.locator('#search').waitFor();
    return { codes, ids };
  };
  const coverNow = (page, key) => page.evaluate(async (key) => {
    const mm = await import('./js/meetings.js'); const ph = await import('./js/photos.js');
    const m = await mm.getMeeting(key); const byGlass = mm.notesByGlass(m, await mm.meetingNotes(key));
    const notePh = {}; for (const n of byGlass) if (n) notePh[n.id] = await ph.notePhotos(n.id);
    const r = mm.resolveCover(m, byGlass, notePh, await ph.getPhoto(ph.meetingOwner(key), 'extra'));
    return { from: r.from, id: r.rec ? r.rec.id : null, cover: m.cover || null };
  }, key);
  const previewSize = async (page) => {
    await page.waitForFunction(() => { const i = document.querySelector('#result-preview'); return i && i.complete && i.naturalHeight > 0; });
    return page.locator('#result-preview').evaluate((i) => ({ w: i.naturalWidth, h: i.naturalHeight, from: i.dataset.cover }));
  };

  await test('대표 사진 고르기: 라벨 사진을 고르고, 별도 사진을 붙여 고르고, 사진 없이 만들 수 있으며, 고른 것은 다시 만들 때 그대로다', async () => {
    const ctx = await shotCtx({ acceptDownloads: true }); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const m = { key: '6161', label: '가상 사진 모임', date: '2027-01-08', theme: '가상 테마, 병을 모아서', glasses: FAKE8.slice(0, 3).map((g) => ({ ...g, hidden: false })) };
    const { ids } = await seedMeeting(page, m, [4, 5, 3], { 0: { front: LABEL_A, back: LABEL_B }, 1: { front: LABEL_C } });
    await page.goto(base + '#/meeting/6161');
    await page.locator('#cover-labels .cover-opt').nth(2).waitFor();
    assert.equal(await page.locator('#cover-labels .cover-opt').count(), 3);
    assert.match(await page.locator('#cover-now').innerText(), /기본/);
    await page.locator('#make-result').click();
    const withDefault = await previewSize(page);
    assert.equal(withDefault.from, 'default');
    // 라벨 사진 고르기: 잔 1 뒤 라벨
    await page.locator('#cover-0-back').click();
    await page.waitForFunction(() => document.querySelector('#result-preview')?.dataset.cover === 'label');
    assert.deepEqual((await coverNow(page, '6161')).id, `note:${ids[0]}:back`);
    // 다시 열어도 그대로
    await page.reload();
    await page.locator('#cover-0-back[aria-pressed="true"]').waitFor();
    await page.locator('#make-result').click();
    assert.equal((await previewSize(page)).from, 'label');
    // 별도 사진 붙이기 → 그것이 대표 사진
    await page.locator('#cover-extra-file').setInputFiles(BOTTLES);
    await page.locator('#cover-extra .photo-thumb').waitFor();
    await page.waitForFunction(() => document.querySelector('#result-preview')?.dataset.cover === 'extra');
    let now = await coverNow(page, '6161');
    assert.equal(now.id, 'meeting:6161:extra'); assert.deepEqual(now.cover, { type: 'extra' });
    assert.equal(await page.locator('#cover-blind-note').count(), 0); // 공개 전 잔이 없으면 안내 없음
    const withExtra = await previewSize(page);
    await shot(page, 'meeting-cover-pick');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '결과 카드 내려받기' }).click()]);
    const card = path.join(tmp, 'result-photo.png'); await dl.saveAs(card);
    if (SHOTS) fs.copyFileSync(card, path.join(SHOTS, 'result-card-photo.png'));
    // 사진 없이
    await page.locator('#cover-none').click();
    await page.waitForFunction(() => document.querySelector('#result-preview')?.dataset.cover === 'none');
    const none = await previewSize(page);
    // 가로 사진(1280×853)은 카드 너비 1080에 맞춰 높이 720
    assert.equal(withExtra.h - none.h, 720);
    await page.reload();
    await page.locator('#cover-none[aria-pressed="true"]').waitFor();
    // 대표 사진 자리: 가로·세로 모두 잘리지 않게
    const boxes = await page.evaluate(async () => { const { photoBox } = await import('./js/share.js'); return [photoBox(1280, 960), photoBox(960, 1280), photoBox(1280, 1280)]; });
    assert.deepEqual(boxes, [{ x: 0, w: 1080, h: 810 }, { x: 135, w: 810, h: 1080 }, { x: 0, w: 1080, h: 1080 }]);
    // 별도 사진 바꾸기·지우기
    await page.locator('#cover-extra-file').setInputFiles(LABEL_A);
    await page.locator('#cover-use-extra[aria-pressed="true"]').waitFor();
    await page.locator('#cover-extra-remove').click();
    await page.locator('#cover-extra-add').waitFor();
    now = await coverNow(page, '6161');
    assert.equal(now.cover, null); assert.equal(now.from, 'default'); // 지우면 기본값으로
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('대표 사진 기본값: 오늘의 한 잔(♥, 없으면 별점이 가장 높은 잔)의 앞 라벨, 없으면 뒤 라벨, 그것도 없으면 사진 없는 기존 카드', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const g3 = FAKE8.slice(0, 3).map((g) => ({ ...g, hidden: false }));
    // ♥ 잔 3(앞 라벨 있음)
    let r = await seedMeeting(page, { key: '7171', label: '가상 기본값 1', date: '2027-01-08', glasses: g3 }, [5, 4, 2], { 0: { front: LABEL_A }, 2: { front: LABEL_B, back: LABEL_C } }, 2);
    assert.equal((await coverNow(page, '7171')).id, `note:${r.ids[2]}:front`);
    // ♥ 없음 → 별점이 가장 높은 잔 2, 뒤 라벨만 있음
    r = await seedMeeting(page, { key: '7272', label: '가상 기본값 2', date: '2027-01-08', glasses: g3 }, [3, 5, 4], { 0: { front: LABEL_A }, 1: { back: LABEL_B } });
    assert.equal((await coverNow(page, '7272')).id, `note:${r.ids[1]}:back`);
    // 오늘의 한 잔에 사진이 없음 → 사진 없이(다른 잔 사진으로 대신하지 않음)
    await seedMeeting(page, { key: '7373', label: '가상 기본값 3', date: '2027-01-08', glasses: g3 }, [5, 3, 2], { 1: { front: LABEL_A } });
    assert.deepEqual(await coverNow(page, '7373'), { from: 'none', id: null, cover: null });
    await page.goto(base + '#/meeting/7373');
    await page.locator('#make-result').click();
    const noPhoto = await previewSize(page);
    assert.equal(noPhoto.from, 'none');
    // 사진 없는 카드는 2단계 카드와 같은 높이
    const plain = await page.evaluate(async () => {
      const mm = await import('./js/meetings.js'); const { resultCard } = await import('./js/share.js'); const { glassName } = mm;
      const m = await mm.getMeeting('7373'); const byGlass = mm.notesByGlass(m, await mm.meetingNotes('7373')); const fav = mm.favoriteIndex(byGlass);
      const rows = m.glasses.map((g, i) => (byGlass[i] ? { glass: glassName(m, i), name: g.name, color: g.color, rating: byGlass[i].rating, comment: byGlass[i].comment, fav: i === fav } : null)).filter(Boolean);
      const b = await resultCard({ nickname: '포도알', label: m.label, date: m.date, theme: '', rows });
      const bm = await createImageBitmap(b); return bm.height;
    });
    assert.equal(noPhoto.h, plain);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('공개 전 잔이 남은 모임에서 별도 사진을 고르면 "아직 공개하지 않은 잔이 있어요" 안내가 한 줄 나온다(막지는 않음)', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const m = { key: '8181', label: '가상 공개 전 모임', date: '2027-01-08', glasses: FAKE8.slice(0, 2).map((g, i) => ({ ...g, hidden: i === 1 })) };
    await seedMeeting(page, m, [4, 3], { 0: { front: LABEL_A } });
    await page.goto(base + '#/meeting/8181');
    await page.locator('#cover-extra-add').waitFor();
    assert.equal(await page.locator('#cover-blind-note').count(), 0);
    await page.locator('#cover-extra-file').setInputFiles(BOTTLES);
    await page.locator('#cover-blind-note').waitFor();
    assert.equal(await page.locator('#cover-blind-note').innerText(), '아직 공개하지 않은 잔이 있어요. 사진에 라벨이 보이지 않는지 확인해 주세요.');
    await page.locator('#make-result').click();
    assert.equal((await previewSize(page)).from, 'extra'); // 막지 않음
    // 라벨 사진을 고르면 안내가 사라진다
    await page.locator('#cover-0-front').click();
    await page.waitForFunction(() => !document.querySelector('#cover-blind-note'));
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('모임 지우기: 참석자가 모임을 지우면 별도 사진도 지워지고, 그 모임에서 쓴 기록과 라벨 사진은 남는다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const m = { key: '9191', label: '가상 지울 모임', date: '2027-01-08', glasses: FAKE8.slice(0, 2).map((g) => ({ ...g, hidden: false })) };
    const { ids } = await seedMeeting(page, m, [4, 3], { 0: { front: LABEL_A } });
    await page.goto(base + '#/meeting/9191');
    await page.locator('#cover-extra-file').setInputFiles(BOTTLES);
    await page.locator('#cover-extra .photo-thumb').waitFor();
    assert.ok((await storedPhotos(page)).some((p) => p.id === 'meeting:9191:extra'));
    page.once('dialog', (d) => d.accept());
    await page.locator('#remove-meeting').click();
    await page.waitForFunction(() => location.hash === '#/' || location.hash === '');
    const ps = await storedPhotos(page);
    assert.ok(!ps.some((p) => p.owner === 'meeting:9191'));
    assert.ok(ps.some((p) => p.id === `note:${ids[0]}:front`));
    assert.equal((await allNotes(page)).filter((n) => n.meetingKey === '9191').length, 2);
    assert.equal(await page.evaluate(async () => (await (await import('./js/meetings.js')).getMeeting('9191'))), null);
    await page.goto(base + `#/note/${ids[0]}`);
    await page.locator('#note-photos .photo-thumb').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('사진 포함 내보내기와 되살리기: 라벨 사진·모임 별도 사진·대표 사진 고른 것까지 옮겨지고, 예상 크기가 보이며, 사진 빼고 내보내기와 사진 없는 예전 파일도 된다', async () => {
    const ctx = await shotCtx({ acceptDownloads: true }); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base, '사진옮김');
    const m = { key: '4141', label: '가상 옮길 사진 모임', date: '2027-01-08', glasses: FAKE8.slice(0, 2).map((g) => ({ ...g, hidden: false })) };
    const { ids } = await seedMeeting(page, m, [5, 3], { 0: { front: LABEL_A, back: LABEL_B } });
    await page.goto(base + '#/meeting/4141');
    await page.locator('#cover-extra-file').setInputFiles(BOTTLES);
    await page.locator('#cover-extra .photo-thumb').waitFor();
    await page.locator('#cover-0-back').click();
    await page.locator('#cover-0-back[aria-pressed="true"]').waitFor();
    const before = (await storedPhotos(page)).sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(before.length, 3);
    await page.goto(base + '#/backup');
    const sizeText = await page.locator('#backup-size').innerText();
    assert.match(sizeText, /예상 파일 크기: 약 [\d.]+(KB|MB) \(사진을 빼면 약 \d+KB\)/);
    await shot(page, 'backup-size');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '파일로 저장하기' }).click()]);
    assert.match(dl.suggestedFilename(), /^easy-glass-backup-\d{8}\.txt$/);
    const file = path.join(tmp, 'with-photos.txt'); await dl.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(data.format, 3); assert.equal(data.photos.length, 3);
    assert.deepEqual(data.meetings.find((x) => x.key === '4141').cover, { type: 'label', note: ids[0], slot: 'back' });
    // 예상 크기와 실제 크기가 크게 다르지 않다(±10%)
    const est = Number(sizeText.match(/약 ([\d.]+)(KB|MB)/)[1]) * (sizeText.includes('MB (') ? 1024 * 1024 : 1024);
    const real = fs.statSync(file).size;
    assert.ok(Math.abs(est - real) / real < 0.1, `예상 ${est}, 실제 ${real}`);
    // 사진 빼고
    await page.locator('#backup-nophoto-btn').click();
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '사진 뺀 파일 저장하기' }).click()]);
    const file2 = path.join(tmp, 'no-photos.txt'); await dl2.saveAs(file2);
    const data2 = JSON.parse(fs.readFileSync(file2, 'utf8'));
    assert.deepEqual(data2.photos, []); assert.equal(data2.notes.length, 2);
    assert.ok(fs.statSync(file2).size < real / 5);
    await ctx.close();

    // 빈 휴대폰에 되살리기
    const ctx2 = await newContext({}, base); const p2 = await ctx2.newPage(); const errs2 = await watchErrors(p2);
    await p2.goto(base);
    await p2.getByRole('link', { name: '내보낸 기록 파일이 있어요' }).click();
    await p2.locator('#restore-file').setInputFiles(file);
    await p2.locator('#restore-result').waitFor();
    assert.match(await p2.locator('#restore-result').innerText(), /새로 들어온 기록 2개.*사진 3장/);
    const after = (await storedPhotos(p2)).sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(after.map((p) => [p.id, p.size, p.w, p.h, p.b64]), before.map((p) => [p.id, p.size, p.w, p.h, p.b64]));
    assert.deepEqual((await coverNow(p2, '4141')).id, `note:${ids[0]}:back`);
    await p2.goto(base + '#/meeting/4141');
    await p2.locator('#cover-0-back[aria-pressed="true"]').waitFor();
    await p2.locator('#cover-extra .photo-thumb').waitFor();
    // 같은 파일을 한 번 더: 사진이 늘지 않는다
    await p2.goto(base + '#/restore');
    await p2.locator('#restore-file').setInputFiles(file);
    await p2.locator('#restore-result', { hasText: '이미 있던 기록 2개' }).waitFor();
    assert.ok(!/사진 \d+장/.test(await p2.locator('#restore-result').innerText()));
    assert.equal((await storedPhotos(p2)).length, 3);
    await ctx2.close();

    // 사진 없는 예전 파일(형식 2)과 사진 뺀 파일
    const ctx3 = await newContext({}, base); const p3 = await ctx3.newPage(); const errs3 = await watchErrors(p3);
    await onboard(p3, base);
    const old = path.join(tmp, 'easy-glass-backup-v020.txt');
    fs.writeFileSync(old, JSON.stringify({ kind: 'easy-glass-backup', format: 2, exportedAt: '2027-01-01T00:00:00Z', nickname: '포도알', notes: [{ id: 'v020-x', v: 2, name: '가상 0.2.0 파일 기록', date: '2027-01-01', rating: 4, createdAt: 1, updatedAt: 2 }], meetings: [], hostMeetings: [] }));
    await p3.goto(base + '#/restore');
    await p3.locator('#restore-file').setInputFiles(old);
    await p3.locator('#restore-result').waitFor();
    assert.match(await p3.locator('#restore-result').innerText(), /새로 들어온 기록 1개/);
    await p3.locator('#restore-file').setInputFiles(file2);
    await p3.locator('#restore-result', { hasText: '새로 들어온 기록 2개' }).waitFor(); // 앞의 결과 글이 바뀔 때까지
    assert.deepEqual(await storedPhotos(p3), []);
    assert.ok((await allNotes(p3)).some((n) => n.name === '가상 0.2.0 파일 기록'));
    assert.deepEqual(errs, []); assert.deepEqual(errs2, []); assert.deepEqual(errs3, []);
    await ctx3.close();
  });

  // ---------- 당근 앱(앱 안 브라우저) ----------
  await test('앱 안 브라우저 알아보기 규칙: 당근 후보·안드로이드 웹뷰·아이폰 웹뷰는 앱 안으로, 사파리·크롬·삼성 인터넷·홈 화면 아이콘은 아니다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage();
    await page.goto(base);
    const r = await page.evaluate(async (uas) => {
      const { detectInApp } = await import('./js/inapp-rules.js');
      return uas.map(([ua, opt]) => detectInApp(ua, opt));
    }, [
      [ANDROID_WV + ' DaangnApp/24.1'], [ANDROID_WV], [IOS_WV], [IOS_WV + ' Karrot/24.1'],
      [IPHONE.userAgent], [IPHONE_CHROME_UA], [SAMSUNG_UA], [PHONE.userAgent], [IOS_WV, { standalone: true }],
    ]);
    assert.deepEqual(r.map((x) => [x.inapp, x.app]), [
      [true, 'daangn'], [true, 'other'], [true, 'other'], [true, 'daangn'],
      [false, ''], [false, ''], [false, ''], [false, ''], [false, ''],
    ]);
    await ctx.close();
  });

  for (const [label, dev, first] of [
    ['갤럭시 당근', { ...PHONE, userAgent: ANDROID_WV + ' DaangnApp/24.1' }, 'guide-android'],
    ['아이폰 웹뷰', { ...IPHONE, userAgent: IOS_WV }, 'guide-ios'],
  ]) {
    await test(`앱 안 브라우저 안내(${label}): 기록 전에 안내가 뜨고, 주소 복사와 휴대폰별 방법이 있으며, 무시하고 계속 쓸 수 있다`, async () => {
      const ctx = await newContext({ ...dev, permissions: ['clipboard-read', 'clipboard-write'] }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
      await page.goto(base + '#/new');
      await page.getByRole('heading', { name: '기본 브라우저로 열어 주세요' }).waitFor();
      if (label.includes('당근')) await page.getByText('당근 앱 안의 브라우저').waitFor();
      assert.equal(await page.locator('.guide').first().getAttribute('id'), first); // 내 휴대폰 방법이 먼저
      await page.locator('#guide-ios').waitFor(); await page.locator('#guide-android').waitFor();
      await page.locator('#copy-link').click();
      await page.getByText('주소를 복사했어요').waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), base);
      await page.locator('#stay-inapp').click();
      await page.locator('#nickname').waitFor(); // 무시하면 원래 가려던 곳(처음이라 별칭)으로
      await page.fill('#nickname', '포도알');
      await page.getByRole('button', { name: '시작하기' }).click();
      await page.getByText('포도알님, 반가워요.').waitFor();
      await page.goto(base + '#/new');
      await page.getByRole('heading', { name: '어떤 와인이었나요?' }).waitFor(); // 같은 창에서는 다시 묻지 않는다
      await page.reload();
      await page.getByRole('heading', { name: '어떤 와인이었나요?' }).waitFor();
      await page.goto(base + '#/settings');
      await page.locator('#env-text').waitFor({ state: 'attached' });
      assert.match(await page.locator('#env-text').textContent(), /앱 안 브라우저: 예/);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }

  await test('일반 브라우저(아이폰 사파리)에서는 안내가 뜨지 않고, 홈 화면 안내에 사파리와 아이콘의 저장 공간이 따로라는 말이 있다', async () => {
    const ctx = await newContext(IPHONE, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    assert.equal(await page.locator('#inapp-guide').count(), 0);
    await page.goto(base + '#/home-guide');
    await page.locator('#ios-storage-note').waitFor();
    assert.match(await page.locator('#ios-storage-note').innerText(), /사파리와 홈 화면 아이콘의 저장 공간이 따로/);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  // ---------- 내보내기와 되살리기 ----------
  await test('내보내기와 되살리기: 기록과 받은 모임을 파일로 내보내 빈 휴대폰에 되살린다', async () => {
    const ctx = await newContext({ acceptDownloads: true }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base, '옮길별칭');
    await page.goto(base + '#/receive');
    await page.fill('#code-input', meetingCodes.list);
    await page.getByRole('button', { name: '넣기', exact: true }).click();
    await page.locator('.glass-item').nth(0).getByRole('link', { name: '기록하기' }).click();
    await page.getByRole('radio', { name: '별 3개' }).click();
    await saveNote(page);
    await page.goto(base + '#/new');
    await page.fill('#wine-name', '가상 와인 혼자');
    await page.fill('#comment', '옮겨질 소감');
    await saveNote(page);
    await page.goto(base + '#/settings');
    await page.getByRole('link', { name: '기록 전체를 파일로 내보내기' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '파일로 저장하기' }).click()]);
    assert.match(dl.suggestedFilename(), /^easy-glass-backup-\d{8}\.txt$/);
    const file = path.join(tmp, dl.suggestedFilename());
    await dl.saveAs(file);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(data.kind, 'easy-glass-backup'); assert.equal(data.notes.length, 2); assert.equal(data.meetings.length, 1);
    await ctx.close();

    const ctx2 = await newContext({}, base); const p2 = await ctx2.newPage(); const errs2 = await watchErrors(p2);
    await p2.goto(base);
    await p2.getByRole('link', { name: '내보낸 기록 파일이 있어요' }).click();
    await p2.locator('#restore-file').setInputFiles(file);
    await p2.locator('#restore-result').waitFor();
    assert.match(await p2.locator('#restore-result').innerText(), /새로 들어온 기록 2개/);
    await p2.getByRole('button', { name: '기록 보러 가기' }).click();
    await p2.getByText('가상 와인 혼자').waitFor();
    await p2.goto(base);
    await p2.getByText('옮길별칭님, 반가워요.').waitFor();
    await p2.getByRole('link', { name: /가상 겨울 모임/ }).click();
    await p2.locator('.glass-item').nth(0).getByRole('link', { name: '기록 보기' }).waitFor();
    // 같은 파일을 한 번 더 되살려도 늘어나지 않는다
    await p2.goto(base + '#/restore');
    await p2.locator('#restore-file').setInputFiles(file);
    await p2.locator('#restore-result').waitFor();
    assert.match(await p2.locator('#restore-result').innerText(), /이미 있던 기록 2개/);
    // 다른 파일은 받지 않는다
    const bad = path.join(tmp, 'bad.txt'); fs.writeFileSync(bad, '{"kind":"tasting-note-backup","notes":[]}');
    await p2.locator('#restore-file').setInputFiles(bad);
    await p2.getByText('이 앱에서 내보낸 파일이 아니에요.').waitFor();
    assert.deepEqual(errs, []); assert.deepEqual(errs2, []);
    await ctx2.close();
  });

  // ---------- 그 밖에 (tasting-note에서 옮긴 점검) ----------
  await test('인터넷이 끊겨도 앱이 열리고 기록을 저장할 수 있다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await waitForController(page);
    await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('easy-glass-')));
    await ctx.setOffline(true);
    await page.reload();
    await page.getByRole('heading', { name: '편안하게 와인 한 잔' }).waitFor();
    await page.goto(base + '#/new');
    await page.fill('#wine-name', '가상 오프라인 와인');
    await openFold(page, 'fold-nose');
    await page.getByRole('button', { name: '사과', exact: true }).click();
    await saveNote(page);
    await page.goto(base + '#/varieties');
    await page.getByRole('link', { name: /네비올로/ }).waitFor();
    await page.goto(base + '#/notes');
    await page.getByText('가상 오프라인 와인').waitFor();
    await ctx.setOffline(false);
    assert.deepEqual(errs.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e)), []);
    await ctx.close();
  });

  await test('새 버전을 올리면 "새 버전이 있습니다" 안내와 새로고침 버튼이 뜬다', async () => {
    const copy = path.join(tmp, 'site');
    fs.cpSync(ROOT, copy, { recursive: true, filter: (s) => !/node_modules|\.git$|\.git\//.test(s) });
    const P2 = 8124; const base2 = `http://localhost:${P2}/easy-glass/`;
    const s2 = await startServer(copy, P2);
    const ctx = await newContext({}, base2); const page = await ctx.newPage();
    await onboard(page, base2);
    await waitForController(page);
    await page.goto(base2 + '#/settings');
    await page.getByText('버전 ' + APP_VERSION).waitFor();
    const swPath = path.join(copy, 'sw.js');
    fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = '9.9.9'"));
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await page.getByText('새 버전이 있습니다.').waitFor({ timeout: 15000 });
    await Promise.all([page.waitForEvent('load', { timeout: 15000 }), page.getByRole('button', { name: '새로고침' }).click()]);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.goto(base2 + '#/settings');
    await page.getByText('버전 9.9.9').waitFor({ timeout: 15000 });
    await ctx.close();
    await new Promise((r) => s2.close(r));
  });

  await test('처음 화면과 설정에 "시험판" 표시', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.locator('.home .beta-tag', { hasText: '시험판' }).waitFor();
    await page.goto(base + '#/settings');
    await page.locator('.version').getByText('시험판').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('의견 보내기: 정해진 글이 공유 창에 들어가고 별칭·기록 내용은 없다. 공유 창이 없으면 복사 버튼', async () => {
    const ctx = await newContext({ userAgent: SAMSUNG_UA }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; });
    await onboard(page, base, '비밀별칭');
    await waitForController(page);
    await page.goto(base + '#/settings');
    await page.locator('.feedback-preview', { hasText: '버전: ' + APP_VERSION }).waitFor();
    await page.getByRole('button', { name: '의견 보내기' }).click();
    const shared = await page.evaluate(() => window.__shared);
    assert.equal(shared.text, ['[와인 한 잔 의견]', '버전: ' + APP_VERSION, '휴대폰: 갤럭시', '브라우저: 삼성 인터넷', '홈 화면 앱으로 열었나요: 아니요', '불편했던 점: '].join('\n'));
    assert.ok(!/비밀별칭/.test(JSON.stringify(shared)));
    await ctx.close();
    const ctx2 = await newContext({ permissions: ['clipboard-read', 'clipboard-write'] }, base); const p2 = await ctx2.newPage();
    await p2.addInitScript(() => { delete Navigator.prototype.share; delete navigator.share; });
    await onboard(p2, base);
    await p2.goto(base + '#/settings');
    await p2.getByRole('button', { name: '글 복사하기' }).click();
    await p2.getByText('글을 복사했어요.').waitFor();
    assert.match(await p2.evaluate(() => navigator.clipboard.readText()), /^\[와인 한 잔 의견\]\n버전: /);
    assert.deepEqual(errs, []);
    await ctx2.close();
  });

  await test('글자 크기 키우기가 바로 적용되고 다시 열어도 유지된다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage();
    await onboard(page, base);
    await page.goto(base + '#/settings');
    const before = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    await page.getByRole('radio', { name: '아주 크게' }).click();
    await page.waitForTimeout(200);
    await page.reload();
    await page.getByRole('heading', { name: '설정' }).waitFor();
    const after = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    assert.ok(after > before, `${before} → ${after}`);
    await ctx.close();
  });

  await test('외부 주소로 나간 요청이 0건이다', async () => {
    assert.deepEqual(external, []);
  });

  await new Promise((r) => server.close(r));
  await browser.close();

  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok} / ${results.length} 통과, 외부 요청 ${external.length}건`);
  fs.writeFileSync(path.join(tmp, 'results.json'), JSON.stringify({ results, external }, null, 1));
  console.log('결과 파일:', path.join(tmp, 'results.json'));
  process.exit(ok === results.length ? 0 : 1);
})();
