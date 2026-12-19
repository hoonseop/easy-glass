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
