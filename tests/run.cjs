// 자동 점검: node tests/run.cjs
// 환경 변수: ONLY=정규식(이름이 맞는 점검만), SHOTS=1(모임 모드 캡처 docs/screenshots/19~31), CHROME_PATH=브라우저 경로(내 크롬으로 돌리기)
// 하위 경로(/tasting-note/)로 로컬 서버를 띄우고, 휴대폰 화면 크기로 주요 기능을 확인한다.
// 테스트 데이터는 모두 가짜다(실명·실제 와인 목록 없음).
const { chromium, devices } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
const APP_VERSION = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
const PHONE = { ...devices['Pixel 7'], deviceScaleFactor: 1 };
const IPHONE = { ...devices['iPhone 13'], deviceScaleFactor: 1 };
const IPHONE_CHROME_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1';
const IPHONE_FIREFOX_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15';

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
    // 인터넷 주소(http/https)만 센다. kakaotalk://, intent:// 는 휴대폰 앱으로 넘기는 주소라 따로 확인한다.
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
  await page.getByRole('button', { name: '시작하기' }).click();
  await page.fill('#nickname', nick);
  await page.getByRole('button', { name: '다음' }).click();
  await page.getByRole('button', { name: /나중에 할게요|계속하기/ }).click();
  await page.getByRole('heading', { name: '와인 시음 노트' }).waitFor();
}

// 기록 하나 쓰기. 각 단계(data-step)에 맞는 값을 고른다.
async function writeNote(page, base, n) {
  await page.goto(base + (n.start || '#/new'));
  const seen = [];
  for (let guard = 0; guard < 25; guard++) {
    const step = await page.locator('main.step').getAttribute('data-step');
    seen.push(step);
    const pick = (name) => page.getByRole('radio', { name, exact: true }).click();
    switch (step) {
      case 'name': await page.fill('#wine-name', n.name); break;
      case 'color': await pick(n.colorLabel); break;
      case 'date':
        if (n.date) await page.fill('#wine-date', n.date);
        if (n.date) await page.locator('#wine-date').dispatchEvent('change');
        break;
      case 'depth': await pick('중간'); break;
      case 'hue': if (n.hue) await pick(n.hue); break;
      case 'noseIntensity': await pick('강함'); break;
      case 'aromas':
        for (const a of n.aromas || []) await page.getByRole('button', { name: a, exact: true }).click();
        break;
      case 'sweetness': await pick('드라이'); break;
      case 'acidity': await pick(n.acidity || '높음'); break;
      case 'tannin': if (n.tannin) await pick(n.tannin); break;
      case 'alcohol': await pick('중간'); break;
      case 'body': await pick(n.body || '중간'); break;
      case 'finish': await pick('중간'); break;
      case 'grape': if (n.grape) await pick(n.grape); break;
      case 'food': await page.fill('#food', n.food || ''); break;
      case 'comment':
        await page.fill('#comment', n.comment || '');
        await page.getByRole('radio', { name: `별 ${n.rating || 3}개` }).click();
        await page.getByRole('button', { name: '저장하기' }).click();
        await page.getByRole('heading', { name: '저장했어요' }).waitFor();
        return seen;
    }
    await page.getByRole('button', { name: '다음', exact: true }).click();
  }
  throw new Error('기록 단계가 끝나지 않음: ' + seen.join(','));
}

async function test(name, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; // 일부만 돌릴 때: ONLY=정규식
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
    // 첫 방문에서는 새로 불러와야 제어가 시작되는 경우가 있다
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  });
}

(async () => {
  browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  // 어떤 브라우저로 도는지 먼저 알린다(CHROME_PATH가 미리 정해진 환경도 있으므로)
  console.log(`브라우저: ${process.env.CHROME_PATH ? `CHROME_PATH=${process.env.CHROME_PATH}` : 'Playwright 기본 Chromium'} ${browser.version()}`);
  const PORT = 8123;
  const base = `http://localhost:${PORT}/tasting-note/`;
  const server = await startServer(ROOT, PORT);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tn-test-'));

  await test("참석자에게 보이는 이름은 '와인모임': 설명 문구가 맞고, 참석자에게 보이는 파일에 '인문학모임'이 없다", async () => {
    // 사이트가 실제로 내보내는 설명
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    assert.equal(await page.locator('meta[name="description"]').getAttribute('content'), '와인모임 와인 시음 노트');
    const manifest = await page.evaluate(async () => (await fetch('./manifest.webmanifest')).json());
    assert.equal(manifest.description, '와인모임 와인 시음 노트');
    assert.deepEqual(errs, []);
    await ctx.close();
    // 참석자에게 보이는 파일: index.html, manifest, js, data, docs의 html·svg(안내 그림 img/도 함께 본다)
    const list = (dir, re) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => re.test(f) && fs.statSync(path.join(ROOT, f)).isFile());
    const files = ['index.html', 'manifest.webmanifest', ...list('js', /\.js$/), ...list('data', /\.json$/), ...list('docs', /\.(html|svg)$/), ...list('img', /\.svg$/)];
    assert.ok(files.length > 30, files.length);
    const found = files.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').includes('인문학모임'));
    assert.deepEqual(found, [], `'인문학모임'이 남은 파일: ${found.join(', ')}`);
    // 카카오톡 보내기 그림의 대화방 이름
    assert.ok(fs.readFileSync(path.join(ROOT, 'docs', 'img', 'share-kakao.svg'), 'utf8').includes('>와인모임<'));
  });

  await test('하위 경로에서 열리고 아이콘·설정 파일·데이터가 모두 응답한다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.getByRole('heading', { name: /환영/ }).waitFor();
    const status = await page.evaluate(async () => {
      const m = await (await fetch('./manifest.webmanifest')).json();
      const urls = ['./manifest.webmanifest', './sw.js', ...m.icons.map((i) => i.src), './icons/apple-touch-icon.png', './data/aromas.json', './data/varieties.json', './data/glossary.json', './data/help.json', './data/sessions.json'];
      const out = {};
      for (const u of urls) out[u] = (await fetch(u)).status;
      return { out, start: new URL(m.start_url, location.href).pathname, scope: new URL(m.scope, location.href).pathname };
    });
    for (const [u, s] of Object.entries(status.out)) assert.equal(s, 200, u);
    assert.equal(status.start, '/tasting-note/');
    assert.equal(status.scope, '/tasting-note/');
    // 서비스 워커가 저장할 파일 목록이 모두 존재하는지
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const files = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
    for (const f of files) assert.ok(fs.existsSync(path.join(ROOT, f)), `sw.js 목록의 파일 없음: ${f}`);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('처음 실행: 별칭 안내 → 홈 화면 추가 안내 → 처음 화면', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.getByRole('button', { name: '시작하기' }).click();
    await page.getByText('실명 대신 별칭을 써 주세요').waitFor();
    await page.getByRole('button', { name: '다음' }).click();
    await page.getByText('별칭을 한 글자 이상').waitFor(); // 빈 별칭은 막는다
    await page.fill('#nickname', '포도알');
    await page.getByRole('button', { name: '다음' }).click();
    await page.getByRole('heading', { name: '홈 화면에 추가해 주세요' }).waitFor();
    await page.getByText('갤럭시 (크롬 또는 삼성 인터넷)').waitFor();
    await page.getByRole('button', { name: '나중에 할게요' }).click();
    await page.getByText('포도알님, 반가워요.').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  let backupPath;
  await test('기록 쓰기·목록·검색·모아 보기, 화이트는 타닌 숨김, 로제는 타닌 선택 사항', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    const red = await writeNote(page, base, { name: '연습용 레드 A', colorLabel: '레드', hue: '루비', aromas: ['체리', '바닐라'], tannin: '높음', body: '묵직함', grape: '카베르네 소비뇽', food: '치즈와 먹으니 덜 떫었다', comment: '진하고 묵직하다', rating: 4, date: '2027-03-05' });
    assert.ok(red.includes('tannin'));
    const white = await writeNote(page, base, { name: '연습용 화이트 B', colorLabel: '화이트', hue: '레몬색', aromas: ['레몬', '풀'], grape: '소비뇽 블랑', comment: '상큼하다', rating: 5, date: '2027-03-05' });
    assert.ok(!white.includes('tannin'), '화이트에 타닌 단계가 보임');
    const rose = await writeNote(page, base, { name: '연습용 로제 C', colorLabel: '로제', hue: '연어색', comment: '가볍다', rating: 3 });
    assert.ok(rose.includes('tannin'), '로제에 타닌 단계가 없음');
    // 회차 날짜를 고르면 회차가 자동으로 선택되어 저장됨
    await page.goto(base + '#/notes/session');
    await page.getByRole('heading', { name: /5차 \(3월\)/ }).waitFor();
    assert.equal(await page.locator('.group').first().locator('.note-item').count(), 2);
    assert.ok(!/null|undefined/.test(await page.locator('.note-list').innerText()), '목록에 null 글자가 보임');
    await page.goto(base + '#/notes/grape');
    await page.getByRole('heading', { name: /소비뇽 블랑/ }).waitFor();
    assert.ok(!/null|undefined/.test(await page.locator('.note-list').innerText()), '품종별 목록에 null 글자가 보임');
    await page.goto(base + '#/notes/date');
    await page.fill('#search', '바닐라');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.note-item').count(), 1);
    assert.match(await page.locator('.note-item').innerText(), /연습용 레드 A/);
    // 기록 보기와 '이게 뭐예요?'
    await page.locator('.note-item').first().click();
    await page.getByRole('heading', { name: '연습용 레드 A' }).waitFor();
    await page.getByText('치즈와 먹으니 덜 떫었다').waitFor();
    // 향: '세기' 줄과 향 목록 줄이 나뉨 (기록 보기와 이미지 카드가 같은 방식)
    const noseRow = page.locator('.detail-row', { has: page.getByText('세기', { exact: true }) });
    assert.equal((await noseRow.locator('dd').innerText()).trim(), '강함');
    const lines = await page.evaluate(async () => (await import('./js/share.js')).noseLines({ noseIntensity: 1, aromas: ['a'], aromaCustom: ['장미'] }, () => '배'));
    assert.deepEqual(lines, ['세기: 중간', '배, 장미']);
    // 이미지 카드 저장
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: '사진으로 저장하기' }).click();
    const d = await dl;
    const png = path.join(tmp, 'card.png'); await d.saveAs(png);
    const head = fs.readFileSync(png).subarray(0, 8).toString('hex');
    assert.equal(head, '89504e470d0a1a0a', '이미지 카드가 PNG가 아님');
    fs.copyFileSync(png, path.join(tmp, 'card-keep.png'));
    // 전체 보관 파일
    await page.goto(base + '#/backup');
    const dl2 = page.waitForEvent('download');
    await page.getByRole('button', { name: '파일로 저장하기' }).click();
    const d2 = await dl2;
    backupPath = path.join(tmp, d2.suggestedFilename() || 'backup.txt'); await d2.saveAs(backupPath);
    assert.match(d2.suggestedFilename(), /^winenote-backup-\d{8}\.txt$/);
    const data = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert.equal(data.notes.length, 3);
    assert.equal(data.format, 2, '보관 파일 형식이 2가 아님');
    assert.ok(data.notes.every((n) => n.v === 2 && Array.isArray(n.labelGrapes)), '기록 형식 표시가 없음');
    // 보관 후 '보관하지 않은 기록' 안내가 사라짐 (보관 표시가 기기에 기록된 뒤 뜨는 알림을 기다림)
    await page.getByText('보관했어요.').waitFor();
    await page.goto(base);
    assert.equal(await page.getByText(/따로 보관하지 않은 기록/).count(), 0);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('보관 파일로 다른 휴대폰(빈 저장소)에 기록 되살리기', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.getByRole('link', { name: '예전에 보관한 기록이 있어요' }).click();
    await page.setInputFiles('#restore-file', backupPath);
    await page.getByText('새로 들어온 기록 3개').waitFor();
    await page.getByRole('button', { name: '기록 보러 가기' }).click();
    await page.waitForURL(/#\/notes/);
    await page.locator('.note-item').nth(2).waitFor();
    assert.equal(await page.locator('.note-item').count(), 3);
    // 같은 파일을 다시 넣어도 겹치지 않음
    await page.goto(base + '#/restore');
    await page.setInputFiles('#restore-file', backupPath);
    await page.getByText('이미 있던 기록 3개').waitFor();
    // 엉뚱한 파일은 거절
    const bad = path.join(tmp, 'bad.txt'); fs.writeFileSync(bad, 'hello');
    await page.setInputFiles('#restore-file', bad);
    await page.getByText(/파일을 읽을 수 없어요/).waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('라벨 정보(선택): 접혀 있고, 적으면 상세·검색·품종별 묶기·최근 이름에 반영된다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.goto(base + '#/new');
    const more = page.locator('details#label-more');
    assert.equal(await more.getAttribute('open'), null, '라벨 정보 칸이 처음부터 펼쳐져 있음');
    await page.fill('#wine-name', '가상 와인 라벨');
    await more.locator('summary').click();
    // 빈티지 확인: 잘못된 값은 알기 쉬운 말로 막음
    await page.fill('#vintage', '19');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByText('빈티지는 숫자 4자리(예: 2019)로 적거나 NV를 눌러 주세요.').waitFor();
    await page.fill('#vintage', '2019');
    await page.fill('#producer', '가상 생산자 갑');
    await page.getByRole('radio', { name: '이탈리아' }).click();
    await page.fill('#region', '가상 지역 을');
    await more.getByRole('button', { name: '산지오베제', exact: true }).click();
    await page.fill('#label-grape-custom', '가상 품종 병');
    await more.getByRole('button', { name: '넣기' }).click();
    await page.fill('#label-grape-custom', '샤르도네'); // 8품종 이름을 직접 적으면 그 품종으로
    await more.getByRole('button', { name: '넣기' }).click();
    await more.getByRole('button', { name: '샤르도네', exact: true, pressed: true }).waitFor();
    // 이게 뭐예요: 빈티지와 NV 설명
    await more.getByRole('button', { name: '이게 뭐예요?' }).first().click();
    await page.getByText(/'NV'\(Non-Vintage, 빈티지 없음\)/).waitFor();
    // 나머지 단계 (이름 화면 다음부터)
    for (let guard = 0; guard < 25; guard++) {
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const step = await page.locator('main.step').getAttribute('data-step');
      if (step === 'color') await page.getByRole('radio', { name: '레드', exact: true }).click();
      if (step === 'grape') {
        await page.getByText('라벨을 보지 않고, 맛과 향으로 짐작해 보는 거예요.').waitFor();
        await page.getByRole('radio', { name: '네비올로', exact: true }).click();
      }
      if (step === 'comment') { await page.getByRole('button', { name: '저장하기' }).click(); break; }
    }
    await page.getByRole('heading', { name: '저장했어요' }).waitFor();
    // NV, 라벨 없는 기록 하나 더
    await writeNote(page, base, { name: '가상 와인 무라벨', colorLabel: '화이트', grape: '리슬링', rating: 3 });
    await page.goto(base + '#/new');
    await page.locator('details#label-more summary').click();
    await page.fill('#wine-name', '가상 와인 엔브이');
    await page.getByRole('button', { name: 'NV', exact: true }).click();
    for (let guard = 0; guard < 25; guard++) {
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const step = await page.locator('main.step').getAttribute('data-step');
      if (step === 'color') await page.getByRole('radio', { name: '스파클링', exact: true }).click();
      if (step === 'comment') { await page.getByRole('button', { name: '저장하기' }).click(); break; }
    }
    await page.getByRole('heading', { name: '저장했어요' }).waitFor();

    // 상세: 값이 있는 칸만
    await page.goto(base + '#/notes');
    await page.getByRole('link', { name: /가상 와인 라벨/ }).click();
    await page.getByRole('heading', { name: '라벨 정보' }).waitFor();
    const val = async (label) => (await page.locator('.detail-row', { has: page.getByText(label, { exact: true }) }).locator('dd').innerText()).trim();
    assert.equal(await val('빈티지'), '2019');
    assert.equal(await val('생산자'), '가상 생산자 갑');
    assert.equal(await val('산지'), '가상 지역 을, 이탈리아');
    assert.equal(await val('라벨에 적힌 품종'), '산지오베제, 가상 품종 병, 샤르도네');
    assert.equal(await val('내가 생각한 품종'), '네비올로');
    await page.goto(base + '#/notes');
    await page.getByRole('link', { name: /가상 와인 무라벨/ }).click();
    await page.getByRole('heading', { name: '외관' }).waitFor();
    assert.equal(await page.getByRole('heading', { name: '라벨 정보' }).count(), 0, '라벨 정보가 없는데 칸이 보임');
    await page.goto(base + '#/notes');
    await page.getByRole('link', { name: /가상 와인 엔브이/ }).click();
    assert.equal(await val('빈티지'), 'NV');
    // 카드에 라벨 한 줄
    const line = await page.evaluate(async () => {
      const { labelParts } = await import('./js/note-model.js');
      return labelParts({ vintage: '2019', producer: '갑', region: '을', country: 'it', labelGrapes: ['sangiovese', '병'] }, [{ id: 'sangiovese', name: '산지오베제' }]).join(' · ');
    });
    assert.equal(line, '2019 · 갑 · 을, 이탈리아 · 산지오베제, 병');

    // 검색: 생산자, 산지, 품종
    await page.goto(base + '#/notes/date');
    for (const q of ['가상 생산자', '가상 지역', '이탈리아', '가상 품종 병', '산지오베제']) {
      await page.fill('#search', q); await page.waitForTimeout(80);
      assert.equal(await page.locator('.note-item').count(), 1, `검색 "${q}"`);
    }
    // 품종별: 라벨 품종마다 모두, 라벨 없으면 (추측)
    await page.goto(base + '#/notes/grape');
    const titles = (await page.locator('.group h2').allInnerTexts()).map((t) => t.replace(/\s+\d+개$/, ''));
    assert.deepEqual(titles, ['샤르도네', '리슬링 (추측)', '산지오베제', '가상 품종 병', '품종을 적지 않음']);
    // 최근 이름을 고르면 라벨 정보도 채워짐
    await page.goto(base + '#/new');
    await page.getByRole('button', { name: '가상 와인 라벨', exact: true }).click();
    assert.equal(await page.inputValue('#wine-name'), '가상 와인 라벨');
    assert.notEqual(await page.locator('details#label-more').getAttribute('open'), null);
    assert.equal(await page.inputValue('#vintage'), '2019');
    assert.equal(await page.inputValue('#producer'), '가상 생산자 갑');
    assert.equal(await page.inputValue('#region'), '가상 지역 을');
    await page.getByRole('radio', { name: '이탈리아', checked: true }).waitFor();
    await page.getByRole('button', { name: '가상 품종 병 지우기' }).waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await test('옛 보관 파일(형식 1, v0.1.3)을 새 버전에서 되살리고, 새 보관 파일로 다시 왕복한다', async () => {
    const fixture = path.join(ROOT, 'tests', 'fixtures', 'backup-format1-v0.1.3.txt');
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.goto(base);
    await page.getByRole('link', { name: '예전에 보관한 기록이 있어요' }).click();
    await page.setInputFiles('#restore-file', fixture);
    await page.getByText('새로 들어온 기록 2개').waitFor();
    await page.goto(base + '#/notes');
    await page.getByRole('link', { name: /가상 와인 옛1/ }).click();
    await page.getByText('옛 형식 기록').waitFor();
    assert.equal(await page.getByRole('heading', { name: '라벨 정보' }).count(), 0);
    // 새 형식으로 보관 → 다른 휴대폰에 되살리기
    await page.goto(base + '#/backup');
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: '파일로 저장하기' }).click();
    const f2 = path.join(tmp, 'backup-format2.txt'); await (await dl).saveAs(f2);
    const data = JSON.parse(fs.readFileSync(f2, 'utf8'));
    assert.equal(data.format, 2);
    const old1 = data.notes.find((n) => n.id === 'old-note-1');
    assert.equal(old1.v, 2); assert.equal(old1.vintage, ''); assert.deepEqual(old1.labelGrapes, []);
    assert.equal(old1.grape, 'cabernetsauvignon'); assert.deepEqual(old1.aromaCustom, ['감초']);
    const ctx2 = await newContext({}, base); const p2 = await ctx2.newPage(); const errs2 = await watchErrors(p2);
    await p2.goto(base);
    await p2.getByRole('link', { name: '예전에 보관한 기록이 있어요' }).click();
    await p2.setInputFiles('#restore-file', f2);
    await p2.getByText('새로 들어온 기록 2개').waitFor();
    // 더 새 형식의 파일은 알기 쉬운 말로 거절
    const f3 = path.join(tmp, 'backup-format3.txt');
    fs.writeFileSync(f3, JSON.stringify({ ...data, format: 3 }));
    await p2.goto(base + '#/restore');
    await p2.setInputFiles('#restore-file', f3);
    await p2.getByText(/더 새 버전의 앱에서 보관한 파일이에요/).waitFor();
    assert.deepEqual(errs, []); assert.deepEqual(errs2, []);
    await ctx.close(); await ctx2.close();
  });

  for (const [oldVer, commit, P4] of [['0.1.3', 'bdcfe00', 8127], ['0.1.4', '035ab27', 8128]]) await test(`v${oldVer}에서 쓴 기록과 최근 이름이 ${APP_VERSION}로 바뀐 뒤에도 그대로 읽히고, 고쳐 저장할 수 있다`, async () => {
    // 옛 버전(main의 그 커밋) 파일로 사이트를 띄워 기록을 쓰고, 같은 주소에 새 버전을 올린다
    const site = path.join(tmp, 'site-upgrade-' + oldVer);
    fs.mkdirSync(site);
    require('child_process').execSync(`git -C "${ROOT}" archive ${commit} | tar -x -C "${site}"`);
    const base4 = `http://localhost:${P4}/tasting-note/`;
    const s4 = await startServer(site, P4);
    const ctx = await newContext({}, base4); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base4, '옛사람');
    await writeNote(page, base4, { name: '가상 와인 업그레이드', colorLabel: '레드', aromas: ['체리'], tannin: '높음', grape: '시라(쉬라즈)', comment: '옛 버전에서 씀', rating: 4 });
    await waitForController(page);
    await page.goto(base4 + '#/settings');
    await page.getByText('버전 ' + oldVer).waitFor();
    const before = await page.evaluate(async () => { const { notes } = await import('./js/db.js'); return notes.all(); });
    assert.equal(before.length, 1); assert.equal(before[0].v, oldVer === '0.1.3' ? undefined : 2);
    // 새 버전 올리기
    fs.cpSync(ROOT, site, { recursive: true, filter: (x) => !/node_modules|\.git$|\.git\//.test(x) });
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await page.getByText('새 버전이 있습니다.').waitFor({ timeout: 15000 });
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: '새로고침' }).click()]);
    await page.goto(base4 + '#/settings');
    await page.getByText('버전 ' + APP_VERSION).waitFor();
    await page.goto(base4 + '#/notes');
    await page.getByRole('link', { name: /가상 와인 업그레이드/ }).click();
    await page.getByText('옛 버전에서 씀').waitFor();
    assert.equal(await page.locator('.detail-row', { has: page.getByText('내가 생각한 품종', { exact: true }) }).locator('dd').innerText(), '시라(쉬라즈)');
    // 옛 형식의 최근 이름(글자만)도 고를 수 있음
    await page.goto(base4 + '#/new');
    await page.getByRole('button', { name: '가상 와인 업그레이드', exact: true }).click();
    assert.equal(await page.inputValue('#wine-name'), '가상 와인 업그레이드');
    // 옛 기록을 고쳐 저장하면 형식 2가 되고, 다른 값은 그대로
    await page.goto(base4 + '#/notes');
    await page.getByRole('link', { name: /가상 와인 업그레이드/ }).click();
    await page.getByRole('link', { name: '고치기' }).click();
    await page.locator('details#label-more summary').click();
    await page.fill('#vintage', '2020');
    for (let guard = 0; guard < 25; guard++) {
      const step = await page.locator('main.step').getAttribute('data-step');
      if (step === 'comment') { await page.getByRole('button', { name: '저장하기' }).click(); break; }
      await page.getByRole('button', { name: '다음', exact: true }).click();
    }
    await page.getByRole('heading', { name: '저장했어요' }).waitFor();
    const after = await page.evaluate(async () => { const { notes } = await import('./js/db.js'); return notes.all(); });
    assert.equal(after.length, 1);
    const a = after[0]; const b = before[0];
    assert.equal(a.v, 2); assert.equal(a.vintage, '2020'); assert.equal(a.id, b.id); assert.equal(a.createdAt, b.createdAt);
    for (const k of ['name', 'color', 'grape', 'tannin', 'comment', 'rating', 'date']) assert.deepEqual(a[k], b[k], k);
    assert.deepEqual(a.aromas, b.aromas);
    assert.deepEqual(errs, []);
    await ctx.close();
    await new Promise((r) => s4.close(r));
  });

  await test(`아로마 칩: v0.2.1에서 고른 향이 ${APP_VERSION}의 바뀐 이름·묶음으로 그대로 보이고, 새 칩과 휘발유·타르 설명이 있다`, async () => {
    // v0.2.1(main 24b01cc) 사이트에서 이름·묶음이 바뀌는 칩을 골라 기록하고, 같은 주소에 새 버전을 올린다
    const site = path.join(tmp, 'site-upgrade-aromas');
    fs.mkdirSync(site);
    require('child_process').execSync(`git -C "${ROOT}" archive 24b01cc | tar -x -C "${site}"`);
    const P5 = 8129; const base5 = `http://localhost:${P5}/tasting-note/`;
    const s5 = await startServer(site, P5);
    const ctx = await newContext({}, base5); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base5, '향사람');
    await writeNote(page, base5, { name: '가상 와인 향', colorLabel: '레드', aromas: ['블랙커런트', '민트', '버섯', '꿀', '젖은 흙'], tannin: '높음', comment: '옛 칩', rating: 3 });
    await waitForController(page);
    const before = (await page.evaluate(async () => (await import('./js/db.js')).notes.all()))[0];
    assert.deepEqual([...before.aromas].sort(), ['blackcurrant', 'honey', 'mint', 'mushroom', 'wetearth']);
    fs.cpSync(ROOT, site, { recursive: true, filter: (x) => !/node_modules|\.git$|\.git\//.test(x) });
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await page.getByText('새 버전이 있습니다.').waitFor({ timeout: 15000 });
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: '새로고침' }).click()]);
    await page.goto(base5 + '#/settings');
    await page.getByText('버전 ' + APP_VERSION).waitFor();
    // 기록 보기: 바뀐 이름으로 보인다
    await page.goto(base5 + `#/note/${before.id}`);
    const felt = await page.locator('.detail-row', { has: page.getByText('느낀 향', { exact: true }) }).locator('dd').innerText();
    assert.deepEqual(felt.split(', ').sort(), ['꿀', '민트·유칼립투스', '버섯', '블랙커런트(카시스)', '젖은 흙'].sort());
    // 고치기: 고른 칩이 새 묶음 안에서 선택된 채로 나온다
    await page.getByRole('link', { name: '고치기' }).click();
    for (let guard = 0; guard < 10 && await page.locator('main.step').getAttribute('data-step') !== 'aromas'; guard++) {
      await page.getByRole('button', { name: '다음', exact: true }).click();
    }
    const groups = await page.locator('.aroma-group h3').allInnerTexts();
    assert.deepEqual(groups, ['과일', '꽃', '허브·향신료', '오크·바닐라·토스트', '버터', '빵·효모', '흙·버섯', '가죽·담배', '견과·꿀']);
    const selected = await page.locator('.aroma-group .chip.selected').allInnerTexts();
    assert.deepEqual(selected.sort(), ['꿀', '민트·유칼립투스', '버섯', '블랙커런트(카시스)', '젖은 흙'].sort());
    assert.equal(await page.locator('.aroma-group', { has: page.getByRole('heading', { name: '흙·버섯' }) }).locator('.chip.selected').count(), 2);
    for (const c of ['라임', '감초', '삼나무', '커피·초콜릿', '타르', '휘발유']) assert.equal(await page.getByRole('button', { name: c, exact: true }).count(), 1, c);
    // 휘발유·타르의 '이게 뭐예요?'
    const petrol = page.locator('.chip-help[data-chip="petrol"]');
    await petrol.getByRole('button', { name: '이게 뭐예요?' }).click();
    assert.equal(await petrol.locator('.help-text').innerText(), '오래 숙성한 리슬링에서 나는 기름 같은 향이에요. 결점이 아니라 특징이에요.');
    const tar = page.locator('.chip-help[data-chip="tar"]');
    await tar.getByRole('button', { name: '이게 뭐예요?' }).click();
    assert.equal(await tar.locator('.help-text').innerText(), '네비올로에서 나는 아스팔트나 감초 같은 진하고 어두운 향이에요.');
    assert.equal(await page.locator('.chip-help').count(), 2);
    // 새 칩을 더해 저장하면 예전 칩은 그대로 남는다
    await page.getByRole('button', { name: '휘발유', exact: true }).click();
    for (let guard = 0; guard < 15; guard++) {
      if (await page.locator('main.step').getAttribute('data-step') === 'comment') { await page.getByRole('button', { name: '저장하기' }).click(); break; }
      await page.getByRole('button', { name: '다음', exact: true }).click();
    }
    await page.getByRole('heading', { name: '저장했어요' }).waitFor();
    const after = await page.evaluate(async (id) => (await import('./js/db.js')).notes.get(id), before.id);
    assert.deepEqual([...after.aromas].sort(), [...before.aromas, 'petrol'].sort());
    // 데이터: 칩 id가 겹치지 않고, v0.2.1의 칩 id가 모두 남아 있다
    const now = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'aromas.json'), 'utf8'));
    const old = JSON.parse(require('child_process').execSync(`git -C "${ROOT}" show 24b01cc:data/aromas.json`).toString());
    const ids = (d) => d.levels.flatMap((l) => l.groups.flatMap((g) => g.chips.map((c) => c.id)));
    assert.equal(new Set(ids(now)).size, ids(now).length, '칩 id가 겹침');
    for (const id of ids(old)) assert.ok(ids(now).includes(id), `빠진 칩 ${id}`);
    assert.deepEqual(errs, []);
    await ctx.close();
    await new Promise((r) => s5.close(r));
  });

  await test('인터넷이 끊겨도 앱이 열리고 기록을 저장할 수 있다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await waitForController(page);
    // 데이터 파일과 화면 파일이 모두 저장될 때까지 기다림
    await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('tasting-note-')));
    await ctx.setOffline(true);
    await page.reload();
    await page.getByRole('heading', { name: '와인 시음 노트' }).waitFor();
    await writeNote(page, base, { name: '오프라인 연습 와인', colorLabel: '화이트', aromas: ['사과'], comment: '전파 없이 저장', rating: 4 });
    await page.goto(base + '#/varieties');
    await page.getByRole('link', { name: /네비올로/ }).waitFor();
    await page.goto(base + '#/glossary');
    await page.getByText('타닌', { exact: true }).waitFor();
    await page.getByRole('heading', { name: '5차 (3월)' }).waitFor(); // 용어집 회차 표기
    await page.goto(base + '#/notes');
    await page.getByText('오프라인 연습 와인').waitFor();
    await ctx.setOffline(false);
    assert.deepEqual(errs.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e)), []);
    await ctx.close();
  });

  await test('새 버전을 올리면 "새 버전이 있습니다" 안내와 새로고침 버튼이 뜬다', async () => {
    // 저장소 사본을 다른 포트로 띄우고, 사본의 버전 번호만 바꿔 본다
    const copy = path.join(tmp, 'site');
    fs.cpSync(ROOT, copy, { recursive: true, filter: (s) => !/node_modules|\.git$|\.git\//.test(s) });
    const P2 = 8124; const base2 = `http://localhost:${P2}/tasting-note/`;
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
    await Promise.all([
      page.waitForEvent('load', { timeout: 15000 }), // 새로고침을 누르면 새 버전으로 다시 불러온다
      page.getByRole('button', { name: '새로고침' }).click(),
    ]);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.goto(base2 + '#/settings');
    await page.getByText('버전 9.9.9').waitFor({ timeout: 15000 });
    assert.equal(await page.getByText('새 버전이 있습니다.').count(), 0);
    await ctx.close();
    await new Promise((r) => s2.close(r));
  });

  await test('옛 버전 창이 열려 있어도, 새 버전을 올리면 새로 여는 화면은 새로고침 없이 새 버전이다', async () => {
    // 옛 버전에 반복 버그가 있으면 '새로고침'을 누를 틈이 없으므로, 새 버전이 기다리지 않고 들어와야 한다
    const copy = path.join(tmp, 'site-skip');
    fs.cpSync(ROOT, copy, { recursive: true, filter: (s) => !/node_modules|\.git$|\.git\//.test(s) });
    const P3 = 8126; const base3 = `http://localhost:${P3}/tasting-note/`;
    const s3 = await startServer(copy, P3);
    const ctx = await newContext({}, base3); const oldTab = await ctx.newPage();
    await onboard(oldTab, base3);
    await waitForController(oldTab);
    const swPath = path.join(copy, 'sw.js');
    fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace(/const VERSION = '[^']+'/, "const VERSION = '9.9.9'"));
    // 옛 창은 연 채로 두고 새 버전을 받음
    await oldTab.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
    await oldTab.waitForFunction(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      if (!r.active || r.waiting || r.installing) return false;
      return await new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data.version === '9.9.9'); r.active.postMessage({ type: 'GET_VERSION' }, [ch.port2]); });
    }, null, { timeout: 15000 });
    // 옛 창에는 안내가 뜸
    await oldTab.getByText('새 버전이 있습니다.').waitFor({ timeout: 15000 });
    // 새로 여는 화면은 바로 새 버전
    const newTab = await ctx.newPage();
    await newTab.goto(base3 + '#/settings');
    await newTab.getByText('버전 9.9.9').waitFor({ timeout: 15000 });
    await ctx.close();
    await new Promise((r) => s3.close(r));
  });

  // 카카오톡 전환 시도(kakaotalk://, intent://)를 기록하는 도우미
  function trackHandoffs(page) {
    const list = [];
    page.on('request', (r) => { const u = r.url(); if (/^(kakaotalk|intent):/.test(u)) list.push(u); });
    return list;
  }
  const KAKAO_DEVICES = [
    ['아이폰', { ...IPHONE, userAgent: IPHONE.userAgent + ' KAKAOTALK 10.4.5' }],
    ['갤럭시', { ...devices['Galaxy S9+'], deviceScaleFactor: 1, userAgent: devices['Galaxy S9+'].userAgent + ' KAKAOTALK 10.4.5' }],
  ];

  await test('카카오톡이 아닌 브라우저에서 #/kakao를 열면 전환 없이 처음 화면으로 간다', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    const handoffs = trackHandoffs(page);
    await onboard(page, base);
    await page.goto(base + '#/kakao');
    await page.getByRole('heading', { name: '와인 시음 노트' }).waitFor();
    assert.equal(new URL(page.url()).hash, '#/');
    await page.waitForTimeout(2500); // 예전 코드라면 0.3초 뒤 전환을 시도했을 시간
    assert.deepEqual(handoffs, [], '카카오톡 밖에서 전환 주소로 이동함');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('kakaoAutoOpenTried')), null);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  for (const [label, dev] of KAKAO_DEVICES) {
    await test(`카카오톡(${label}): 전환 주소에 '#/kakao'가 없고 앱 기본 주소이며, 자동 전환은 한 번만 시도한다`, async () => {
      const ctx = await newContext(dev, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
      const handoffs = trackHandoffs(page);
      await page.goto(base + '#/notes'); // 해시가 붙은 주소로 열어도
      await page.getByRole('heading', { name: '휴대폰 기본 브라우저로 열어 주세요' }).waitFor();
      assert.equal(new URL(page.url()).hash, '#/kakao');
      await page.waitForTimeout(2500); // 자동 전환(0.3초)과 안드로이드 크롬 전환(1.5초 뒤)까지 기다림
      const kakao = handoffs.filter((u) => u.startsWith('kakaotalk:'));
      const intents = handoffs.filter((u) => u.startsWith('intent:'));
      assert.equal(kakao.length, 1, `카카오톡 전환 시도 ${kakao.length}번`);
      const target = new URL(kakao[0]).searchParams.get('url');
      assert.equal(target, base, `전환 주소: ${target}`);
      assert.ok(!target.includes('#'), '전환 주소에 # 이 들어 있음');
      // 크롬 intent 주소(요청 기록에서는 # 뒤가 잘리므로 만든 주소를 직접 확인)
      const intentUrl = await page.evaluate(async () => (await import('./js/platform.js')).chromeIntentUrl());
      assert.ok(!intentUrl.includes('#/kakao'), intentUrl);
      assert.equal(intentUrl, `intent://${base.replace(/^https?:\/\//, '')}#Intent;scheme=http;package=com.android.chrome;end`);
      if (label === '갤럭시') assert.equal(intents.length, 1, `크롬 전환 시도 ${intents.length}번`);
      else assert.equal(intents.length, 0, '아이폰에서 크롬 intent를 시도함');
      // 같은 창에서 다시 열어도 자동 전환은 다시 하지 않음 (무한 반복 방지)
      await page.reload();
      await page.getByRole('heading', { name: '휴대폰 기본 브라우저로 열어 주세요' }).waitFor();
      await page.waitForTimeout(2500);
      assert.equal(handoffs.filter((u) => u.startsWith('kakaotalk:')).length, 1, '다시 열었을 때 자동 전환을 또 시도함');
      await page.getByText('"다시 시도하기"를 누르거나').waitFor();
      assert.equal(await page.locator('img.guide-img').count(), 2);
      await page.getByText('기본 브라우저를 크롬으로 쓰면 크롬에서 열립니다.').waitFor(); // 아이폰 설명
      for (const img of await page.locator('img.guide-img').all()) assert.ok(await img.evaluate((i) => i.complete && i.naturalWidth > 0), '안내 그림이 안 보임');
      // '다시 시도하기'는 누를 때만 한 번 더 시도
      await page.getByRole('button', { name: '다시 시도하기' }).click();
      await page.waitForTimeout(500);
      const again = handoffs.filter((u) => u.startsWith('kakaotalk:'));
      assert.equal(again.length, 2);
      assert.equal(new URL(again[1]).searchParams.get('url'), base);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }

  for (const [label, ua] of [['사파리', IPHONE.userAgent], ['크롬', IPHONE_CHROME_UA], ['Firefox', IPHONE_FIREFOX_UA]]) {
    await test(`아이폰 ${label}: 홈 화면 추가 안내가 공유 버튼 위치(사파리·크롬)를 함께 알려 주고, 첫 기록 전 권유가 뜨며 "나중에"로 넘어갈 수 있다`, async () => {
      const ctx = await newContext({ ...IPHONE, userAgent: ua }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
      await page.goto(base);
      await page.getByRole('button', { name: '시작하기' }).click();
      await page.fill('#nickname', '포도알');
      await page.getByRole('button', { name: '다음' }).click();
      await page.getByRole('heading', { name: '아이폰', exact: true }).waitFor();
      await page.getByText('사파리는 화면 아래, 크롬은 주소창 오른쪽에 있어요.').waitFor();
      await page.getByRole('button', { name: '나중에 할게요' }).click();
      await page.getByRole('button', { name: /새 기록 쓰기/ }).click();
      await page.getByText('아이폰은 꼭 먼저 해 주세요.').waitFor();
      const main = await page.locator('main').innerText();
      assert.ok(!/Safari|사파리에서 쓴/.test(main), '권유 화면에 사파리 전용 문구가 있음');
      assert.match(main, /브라우저에서 쓴 기록은 지워질 수 있고/);
      assert.match(main, /크롬은 주소창 오른쪽/);
      await page.getByRole('button', { name: '나중에 할게요' }).click();
      await page.locator('main.step[data-step="name"]').waitFor();
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }

  await test('처음 화면과 설정에 "시험판" 표시', async () => {
    const ctx = await newContext({}, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await onboard(page, base);
    await page.locator('.home .beta-tag', { hasText: '시험판' }).waitFor();
    await page.goto(base + '#/settings');
    await page.locator('.version').getByText('시험판').waitFor();
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  const fbCases = [
    ['아이폰 사파리', IPHONE, '아이폰', '사파리'],
    ['아이폰 크롬', { ...IPHONE, userAgent: IPHONE_CHROME_UA }, '아이폰', '크롬'],
    ['갤럭시 삼성 인터넷', { ...PHONE, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36' }, '갤럭시', '삼성 인터넷'],
    ['갤럭시 크롬', PHONE, '갤럭시', '크롬'],
  ];
  for (const [label, dev, phone, br] of fbCases) {
    await test(`의견 보내기(${label}): 공유 창에 정해진 글이 들어가고 별칭·기록 내용은 없다`, async () => {
      const ctx = await newContext(dev, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
      // 휴대폰 공유 창 대신 보낸 글을 받아 둔다
      await page.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; });
      await onboard(page, base, '비밀별칭');
      await writeNote(page, base, { name: '의견시험와인', colorLabel: '화이트', comment: '기록내용', rating: 3 });
      await waitForController(page);
      await page.goto(base + '#/settings');
      await page.locator('.feedback-preview', { hasText: '버전: ' + APP_VERSION }).waitFor();
      assert.equal(await page.getByRole('button', { name: '글 복사하기' }).count(), 0);
      await page.getByRole('button', { name: '의견 보내기' }).click();
      const shared = await page.evaluate(() => window.__shared);
      assert.equal(shared.text, ['[와인 노트 의견]', '버전: ' + APP_VERSION, `휴대폰: ${phone}`, `브라우저: ${br}`, '홈 화면 앱으로 열었나요: 아니요', '불편했던 점: '].join('\n'));
      assert.ok(!/비밀별칭|의견시험와인|기록내용/.test(JSON.stringify(shared)));
      assert.equal(await page.getByRole('button', { name: '글 복사하기' }).count(), 0);
      assert.deepEqual(errs, []);
      await ctx.close();
    });
  }

  await test('의견 보내기: 공유 창을 열 수 없으면 "글 복사하기" 버튼으로 같은 글을 복사한다', async () => {
    const ctx = await newContext({ permissions: ['clipboard-read', 'clipboard-write'] }, base); const page = await ctx.newPage(); const errs = await watchErrors(page);
    await page.addInitScript(() => { delete Navigator.prototype.share; delete navigator.share; });
    await onboard(page, base);
    await page.goto(base + '#/settings');
    await page.locator('.feedback-preview').waitFor();
    assert.equal(await page.getByRole('button', { name: '의견 보내기' }).count(), 0);
    await page.getByRole('button', { name: '글 복사하기' }).click();
    await page.getByText('글을 복사했어요.').waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.equal(copied, await page.locator('.feedback-preview').innerText());
    assert.match(copied, /^\[와인 노트 의견\]\n버전: /);
    // 공유 창이 열리다 실패해도 복사 버튼이 나온다
    const page2 = await ctx.newPage(); const errs2 = await watchErrors(page2);
    await page2.addInitScript(() => { navigator.share = async () => { throw new Error('막힘'); }; });
    await page2.goto(base + '#/settings');
    await page2.getByRole('button', { name: '의견 보내기' }).click();
    await page2.getByRole('button', { name: '글 복사하기' }).waitFor();
    assert.equal(await page2.getByRole('button', { name: '의견 보내기' }).count(), 0);
    assert.deepEqual(errs2, []);
    assert.deepEqual(errs, []);
    await ctx.close();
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

  // 모임 모드(v0.2.0): tests/meeting.cjs
  await require('./meeting.cjs')({ test, newContext, watchErrors, onboard, writeNote, startServer, ROOT, tmp, browser });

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
