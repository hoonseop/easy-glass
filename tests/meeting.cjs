// 모임 모드(v0.2.0) 자동 점검. tests/run.cjs에서 불러 쓴다.
// 주최자 비밀번호는 시험 파일에 넣지 않는다: 사이트를 임시 폴더에 복사하고, 복사본의 HOST_HASH만 시험용 비밀번호의 값으로 바꿔 띄운다.
// 시험 데이터의 와인 이름은 모두 '가상 와인 N' 같은 지어낸 이름이다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');

const TEST_PW = 'test-only-host-pw';
// SHOTS=1 이면 PR·문서용 캡처를 docs/screenshots/ 에 2배 해상도로 남긴다
const SHOTS = !!process.env.SHOTS;
const CTX = SHOTS ? { deviceScaleFactor: 2 } : {};
const LONG = (i) => `가상 와인 ${i} 아주 긴 이름 시험용 리저브 셀렉션 에디션 한정판`.slice(0, 40);

module.exports = async function meetingTests({ test, newContext, watchErrors, onboard, writeNote, startServer, ROOT, tmp }) {
  const site = path.join(tmp, 'site-host');
  fs.cpSync(ROOT, site, { recursive: true, filter: (x) => !/node_modules|\.git$|\.git\//.test(x) });
  const authFile = path.join(site, 'js', 'host-auth.js');
  const hash = crypto.createHash('sha256').update('tasting-note-host:' + TEST_PW).digest('hex');
  fs.writeFileSync(authFile, fs.readFileSync(authFile, 'utf8').replace(/HOST_HASH = '[0-9a-f]{64}'/, `HOST_HASH = '${hash}'`));
  const PORT = 8131;
  const base = `http://localhost:${PORT}/tasting-note/`;
  const server = await startServer(site, PORT);
  const report = {};
  const noToast = (pg) => pg.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  const shotPath = (name, docName) => (SHOTS ? path.join(ROOT, 'docs', 'screenshots', docName + '.png') : path.join(tmp, name + '.png'));

  const ready = async (ctx) => {
    const page = await ctx.newPage();
    const errs = await watchErrors(page);
    const dialogs = []; // 뜬 확인 창 문구. dismissNext()를 부르면 다음 확인 창 하나를 취소한다
    let dismiss = 0;
    page.on('dialog', (d) => { dialogs.push(d.message()); if (dismiss > 0) { dismiss--; d.dismiss(); } else d.accept(); });
    await onboard(page, base);
    return { page, errs, dialogs, dismissNext: () => { dismiss++; } };
  };
  const hostLogin = async (page) => {
    await page.goto(base + '#/settings');
    await page.getByRole('link', { name: '주최자', exact: true }).click();
    await page.fill('#host-pw', TEST_PW);
    await page.getByRole('button', { name: '들어가기' }).click();
    await page.getByRole('button', { name: '＋ 새 회차 만들기' }).waitFor();
  };
  // 주최자 휴대폰에 저장된 회차를 직접 고친다(5잔 정답을 화면으로 일일이 누르는 대신)
  // glasses: { 잔 번호: 덮어쓸 값 }
  const hostPatch = (page, glasses) => page.evaluate(async (patch) => {
    const { hostList, hostSave } = await import('./js/meetings.js');
    const m = (await hostList())[0];
    for (const [i, v] of Object.entries(patch)) Object.assign(m.glasses[i], v);
    await hostSave(m);
    return m.key;
  }, glasses);
  const receive = async (page, text) => {
    await page.goto(base + '#/receive');
    await page.fill('#code-input', text);
    await page.getByRole('button', { name: '넣기', exact: true }).click();
  };
  const longCode = async (page, id) => page.locator('#' + id).inputValue();

  // ---------- 코드와 채점(화면 없이 모듈만) ----------
  await test('모임 코드: 목록 긴 코드·짧은 코드·정답·키트 왕복, 잘못된 코드와 다른 버전 거절', async () => {
    const ctx = await newContext(CTX, base); const page = await ctx.newPage();
    await page.goto(base + '#/welcome');
    const r = await page.evaluate(async () => {
      const c = await import('./js/codec.js');
      const ctxd = { sessions: (await (await fetch('./data/sessions.json')).json()).sessions, varieties: (await (await fetch('./data/varieties.json')).json()).varieties };
      const out = {};
      const tasting = { key: '4821', type: 'tasting', session: '2027-1', label: '5차 (3월)', date: '2027-03-05', glasses: [
        { color: 'red', name: '가상 와인 1', vintage: '2019', producer: '가상 양조장', country: 'fr', region: '가상 지역', labelGrapes: ['pinotnoir', '가상품종'] },
        { color: 'white', name: '가상 와인 2', hidden: true, vintage: 'NV' },
      ] };
      const L = c.encodeList(tasting);
      const fromQr = c.decodeAny(L, ctxd);
      const fromLong = c.decodeAny('단체방 안내 글\n' + c.toLongCode(L) + '\n뒤에 붙은 글', ctxd);
      out.list = [fromQr.meeting, fromLong.meeting];
      const blind = { key: '1357', type: 'blind', session: '2027-4', cert: true, glasses: [
        { color: 'white', ans: { grape: 'chardonnay', acidity: 1, tannin: null, body: 4 } },
        { color: 'red', ans: { grape: 'nebbiolo', acidity: 2, tannin: 2, body: 2 } },
        { color: 'rose', ans: { grape: 'pinotnoir', acidity: 3, tannin: null, body: 0 } },
        { color: 'sparkling', ans: { grape: 'chardonnay', acidity: 2, tannin: null, body: 0 } },
        { color: 'sweet', ans: { grape: 'riesling', acidity: 2, tannin: null, body: 1 } },
      ] };
      out.setup = c.encodeSetupShort(blind, ctxd.sessions);
      out.setupDec = c.decodeAny(out.setup, ctxd).meeting;
      out.ans = c.encodeAnswersShort(blind, ctxd.varieties);
      out.ansDec = c.decodeAny(out.ans, ctxd).reveal.answers;
      out.kit = c.encodeKitShort([2, 0, 3, 1]);
      out.kitDec = c.decodeAny(out.kit, ctxd).perm;
      const err = (t) => { try { c.decodeAny(t, ctxd); return 'OK'; } catch (e) { return (e instanceof c.CodeError ? 'CodeError:' : 'Other:') + e.message; } };
      const digits = out.ans.replace(/-/g, '');
      const flip = digits.slice(0, 6) + ((Number(digits[6]) + 1) % 10) + digits.slice(7);
      // 버전만 2로 바꾸고 검사값을 다시 맞춘 짧은 코드
      const v2body = digits[0] + '2' + digits.slice(2, -2);
      const v2 = v2body + c.mod97Check(v2body);
      const longV2body = 'WN2' + L.slice(3, L.lastIndexOf('|'));
      out.errors = {
        typo: err(flip), cut: err(out.ans.slice(0, -3)), random: err('1234-5678-9012'), text: err('안녕하세요'), empty: err(''),
        shortV2: err(v2), longV2: err(c.toLongCode(longV2body + '|' + c.crc32(longV2body))),
        longBroken: err(c.toLongCode(L.replace('가상 와인 1', '가상 와인 9'))),
      };
      return out;
    });
    for (const m of r.list) {
      assert.equal(m.key, '4821'); assert.equal(m.type, 'tasting'); assert.equal(m.label, '5차 (3월)');
      assert.deepEqual({ ...m.glasses[0] }, { color: 'red', hidden: false, name: '가상 와인 1', vintage: '2019', producer: '가상 양조장', country: 'fr', region: '가상 지역', labelGrapes: ['pinotnoir', '가상품종'] });
      assert.deepEqual(m.glasses[1], { color: 'white', hidden: true }, '비공개 잔 정보가 새어 나감');
    }
    assert.match(r.setup, /^\d{4}(-\d{1,4})+$/);
    assert.equal(r.setupDec.type, 'blind'); assert.equal(r.setupDec.cert, true); assert.equal(r.setupDec.key, '1357');
    assert.deepEqual(r.setupDec.glasses.map((g) => g.color), ['white', 'red', 'rose', 'sparkling', 'sweet']);
    assert.deepEqual(r.ansDec[1], { grape: 'nebbiolo', acidity: 2, tannin: 2, body: 2 });
    assert.deepEqual(r.ansDec[2], { grape: 'pinotnoir', acidity: 3, tannin: null, body: 0 });
    assert.deepEqual(r.kitDec, [2, 0, 3, 1]);
    for (const k of ['typo', 'cut', 'random']) assert.match(r.errors[k], /^CodeError:코드가 잘렸거나/, k + ' ' + r.errors[k]);
    assert.match(r.errors.text, /^CodeError:코드를 읽을 수 없어요/);
    assert.match(r.errors.empty, /^CodeError:/);
    assert.match(r.errors.shortV2, /^CodeError:다른 버전의 코드예요/);
    assert.match(r.errors.longV2, /^CodeError:다른 버전의 코드예요/);
    assert.match(r.errors.longBroken, /^CodeError:코드가 잘렸거나/);
    report.codes = { setup: r.setup, answers: r.ans, kit: r.kit };
    await ctx.close();
  });

  await test('블라인드 채점: 수료 통과·미달·경계값(정확히 70%, 품종 3잔), 화이트·스파클링·로제 타닌 제외, 두 단계 허용, 낮음+높음 차단, 모두 "중간"은 70% 미만', async () => {
    const ctx = await newContext(CTX, base); const page = await ctx.newPage();
    await page.goto(base + '#/welcome');
    const r = await page.evaluate(async () => {
      const s = await import('./js/scoring.js');
      const G = (c) => ({ color: c });
      // 레드 4잔(각 3항목) + 화이트 1잔(2항목) = 14항목
      const glasses = [G('red'), G('red'), G('red'), G('red'), G('white')];
      const A = [
        { grape: 'syrah', acidity: 0, tannin: 2, body: 2 },
        { grape: 'pinotnoir', acidity: 2, tannin: 0, body: 0 },
        { grape: 'nebbiolo', acidity: 2, tannin: 2, body: 2 },
        { grape: 'cabernetsauvignon', acidity: 1, tannin: 2, body: 2 },
        { grape: 'riesling', acidity: 2, tannin: null, body: 0 },
      ];
      const perfect = A.map((a) => ({ ...a, tannin: a.tannin ?? 1 }));
      const out = {};
      out.perfect = s.scoreBlind(glasses, A, perfect, { cert: true });
      // 14항목 중 10개 맞음 = 71% → 통과. 9개 = 64% → 미달
      const wrongN = (n) => {
        const mine = perfect.map((x) => ({ ...x }));
        let left = n;
        for (const m of mine) for (const k of ['acidity', 'body']) if (left > 0) { m[k] = (m[k] + 1) % 3; left--; }
        return mine;
      };
      out.ten = s.scoreBlind(glasses, A, wrongN(4), { cert: true });
      out.nine = s.scoreBlind(glasses, A, wrongN(5), { cert: true });
      // 정확히 70%: 10항목(레드 0잔 + 화이트 5잔) 중 7개
      const whites = [G('white'), G('sparkling'), G('rose'), G('white'), G('white')];
      const WA = whites.map(() => ({ grape: 'chardonnay', acidity: 2, tannin: 2, body: 0 })); // 타닌 정답이 있어도 화이트·스파클링·로제는 뺀다
      const seven = WA.map((a, i) => ({ grape: i < 3 ? 'chardonnay' : 'riesling', acidity: i < 2 ? 0 : 2, body: i === 4 ? 1 : 0, tannin: 0 }));
      out.exact70 = s.scoreBlind(whites, WA, seven, { cert: true });
      out.twoGrapes = s.scoreBlind(whites, WA, seven.map((m, i) => ({ ...m, grape: i < 2 ? 'chardonnay' : 'riesling' })), { cert: true });
      out.practice = s.scoreBlind(whites, WA, WA, { cert: false });
      // 두 단계 허용: 4 = 중간·높음
      out.range = [s.rangeAccepts(4, 1), s.rangeAccepts(4, 2), s.rangeAccepts(4, 0), s.rangeAccepts(3, 0), s.rangeAccepts(3, 2)];
      out.levels = [s.rangeFromLevels([1, 2]), s.rangeFromLevels([0, 1]), s.rangeFromLevels([0, 2]), s.rangeFromLevels([0, 1, 2]), s.rangeFromLevels([2])];
      // 모두 "중간"으로 답한 사람: 낮음·높음이 뚜렷한 정답 5잔(수료용으로 권하는 섞음)
      const clear = [
        { grape: 'syrah', acidity: 0, tannin: 2, body: 2 },
        { grape: 'pinotnoir', acidity: 2, tannin: 0, body: 0 },
        { grape: 'nebbiolo', acidity: 2, tannin: 2, body: 1 },
        { grape: 'sauvignonblanc', acidity: 2, tannin: null, body: 0 },
        { grape: 'chardonnay', acidity: 1, tannin: null, body: 2 },
      ];
      const cg = [G('red'), G('red'), G('red'), G('white'), G('white')];
      const allMid = clear.map(() => ({ grape: 'syrah', acidity: 1, tannin: 1, body: 1 }));
      out.allMid = s.scoreBlind(cg, clear, allMid, { cert: true });
      // 두 단계 허용이 섞여 있어도 모두 "중간"은 통과하지 못해야 한다(경계 항목 2개만 허용)
      const withRange = clear.map((a, i) => (i === 2 ? { ...a, acidity: 4 } : i === 4 ? { ...a, acidity: 3 } : a));
      out.allMidRange = s.scoreBlind(cg, withRange, allMid, { cert: true });
      out.kit = s.scoreKit([2, 0, 1, 3], [2, 0, 3, 1]);
      return out;
    });
    assert.equal(r.perfect.total, 14); assert.equal(r.perfect.correct, 14); assert.equal(r.perfect.passed, true);
    assert.equal(r.ten.correct, 10); assert.equal(r.ten.percent, 71); assert.equal(r.ten.passed, true);
    assert.equal(r.nine.correct, 9); assert.equal(r.nine.passed, false);
    assert.equal(r.exact70.total, 10, '화이트·스파클링·로제 타닌이 채점에 들어감');
    assert.equal(r.exact70.correct, 7); assert.equal(r.exact70.percent, 70); assert.equal(r.exact70.grapes, 3); assert.equal(r.exact70.passed, true);
    assert.equal(r.twoGrapes.grapes, 2); assert.equal(r.twoGrapes.passed, false);
    assert.equal(r.practice.cert, false); assert.equal(r.practice.passed, false);
    assert.deepEqual(r.range, [true, true, false, true, false]);
    assert.deepEqual(r.levels, [4, 3, null, null, 2]);
    assert.ok(r.allMid.correct * 10 < r.allMid.total * 7, `모두 중간: ${r.allMid.correct}/${r.allMid.total}`);
    assert.ok(r.allMidRange.correct * 10 < r.allMidRange.total * 7, `모두 중간(두 단계 섞임): ${r.allMidRange.correct}/${r.allMidRange.total}`);
    assert.equal(r.allMid.passed, false);
    report.allMiddle = `${r.allMid.correct}/${r.allMid.total} (${r.allMid.percent}%), 두 단계 허용 2개 섞음 ${r.allMidRange.correct}/${r.allMidRange.total} (${r.allMidRange.percent}%)`;
    assert.equal(r.kit.correct, 2);
    await ctx.close();
  });

  await test('QR 용량: 9잔·40자 이름에서 전체·축약 QR 버전을 재고, QR 이미지를 만들어 다시 읽는다', async () => {
    const ctx = await newContext(CTX, base); const page = await ctx.newPage();
    await page.goto(base + '#/welcome');
    const r = await page.evaluate(async (names) => {
      const c = await import('./js/codec.js');
      const q = await import('./js/qr.js');
      const glasses = names.map((n, i) => ({ color: i % 2 ? 'white' : 'red', name: n, vintage: '2019', producer: '가상 양조장 이름이 꽤 긴 곳 에스테이트', country: 'it', region: '가상 지역 이름', labelGrapes: ['sangiovese', 'cabernetsauvignon'] }));
      const m = { key: '9999', type: 'tasting', session: '2027-1', label: '5차 (3월)', date: '2027-03-05', glasses };
      const full = c.encodeList(m); const reduced = c.encodeList(m, { reduced: true });
      const bytes = (t) => new TextEncoder().encode(t).length;
      const fm = q.qrMatrix(full); const rm = q.qrMatrix(reduced);
      const read = async (text) => {
        const canvas = q.qrCanvas(text);
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
        return q.readQrFromFile(new File([blob], 'qr.png', { type: 'image/png' }));
      };
      const small = c.encodeList({ ...m, glasses: glasses.slice(0, 3).map((g, i) => ({ ...g, name: `가상 와인 ${i + 1}` })) });
      const sm = q.qrMatrix(small);
      return {
        fullBytes: bytes(full), fullVersion: fm && fm.version, fullLevel: fm && fm.level,
        reducedBytes: bytes(reduced), reducedVersion: rm.version, reducedLevel: rm.level,
        longChars: c.toLongCode(full).length,
        smallVersion: sm.version,
        readReduced: (await read(reduced)) === reduced,
        readSmall: (await read(small)) === small,
        maxFull: q.MAX_QR_VERSION, maxReduced: q.MAX_QR_VERSION_REDUCED,
      };
    }, Array.from({ length: 9 }, (_, i) => LONG(i + 1)));
    report.capacity = r;
    assert.ok(r.readReduced, '9잔 축약 QR을 다시 읽지 못함');
    assert.ok(r.readSmall, '3잔 QR을 다시 읽지 못함');
    assert.ok(r.reducedVersion <= r.maxReduced, `축약 QR 버전 ${r.reducedVersion}`);
    assert.ok(r.smallVersion <= r.maxFull);
    await ctx.close();
  });

  // ---------- 주최자 → 참석자 (일반 시음) ----------
  let tastingCodes = null;
  await test('일반 시음: 주최자 비밀번호 확인 → 회차·잔 만들기 → QR·긴 코드 → 참석자가 받아 잔 순서대로 기록, 이름·라벨이 채워진다', async () => {
    const hctx = await newContext(CTX, base); const { page: host, errs: herrs } = await ready(hctx);
    // 틀린 비밀번호
    await host.goto(base + '#/host');
    await host.fill('#host-pw', 'wrong');
    await host.getByRole('button', { name: '들어가기' }).click();
    await host.getByText('비밀번호가 맞지 않아요.').waitFor();
    await host.goto(base + '#/host/m/1234'); // 들어가지 않고는 회차 화면도 열리지 않는다
    await host.locator('#host-pw').waitFor();
    await hostLogin(host);
    await host.getByRole('button', { name: '＋ 새 회차 만들기' }).click();
    await host.getByRole('heading', { name: '회차', exact: true }).waitFor();
    await noToast(host); await host.screenshot({ path: shotPath('host-meeting', '19-host-new-meeting') });
    await host.getByRole('radio', { name: /^5차 \(3월\)/ }).click();
    // 잔 1: 이름과 라벨 정보
    await host.getByRole('button', { name: '＋ 잔 추가' }).click();
    await host.locator('#g-name').waitFor();
    await host.getByRole('radio', { name: '레드' }).click();
    await host.fill('#g-name', '가상 와인 1'); await host.locator('#g-name').dispatchEvent('change');
    await host.fill('#g-vintage', '2019'); await host.locator('#g-vintage').dispatchEvent('change');
    await host.fill('#g-producer', '가상 양조장'); await host.locator('#g-producer').dispatchEvent('change');
    await host.getByRole('radio', { name: '프랑스' }).click();
    await host.getByRole('button', { name: '피노 누아' }).click();
    await host.getByRole('button', { name: '저장하고 목록으로' }).click();
    // 잔 2: 화이트, 나중에 공개
    await host.getByRole('button', { name: '＋ 잔 추가' }).click();
    await host.locator('#g-name').waitFor();
    await host.getByRole('radio', { name: '화이트' }).click();
    await host.fill('#g-name', '가상 와인 2'); await host.locator('#g-name').dispatchEvent('change');
    await host.locator('#g-hidden').check();
    await host.getByRole('button', { name: '저장하고 목록으로' }).click();
    // 잔 3
    await host.getByRole('button', { name: '＋ 잔 추가' }).click();
    await host.locator('#g-name').waitFor();
    await host.getByRole('radio', { name: '레드' }).click();
    await host.fill('#g-name', '가상 와인 3'); await host.locator('#g-name').dispatchEvent('change');
    await host.getByRole('button', { name: '저장하고 목록으로' }).click();
    await host.getByRole('link', { name: 'QR·코드로 보내기' }).click();
    await host.locator('.qr-holder canvas').waitFor();
    const qrVersion = Number(await host.locator('.qr-holder').getAttribute('data-qr-version'));
    const list = await longCode(host, 'long-list');
    assert.match(list, /^와인 노트 앱 → 오늘 모임 받기/);
    assert.ok(!list.includes('가상 와인 2'), '비공개 잔 이름이 목록 코드에 보임');
    // QR 이미지 파일
    const qrPng = path.join(tmp, 'tasting-qr.png');
    fs.writeFileSync(qrPng, Buffer.from((await host.locator('.qr-holder canvas').evaluate((c) => c.toDataURL('image/png'))).split(',')[1], 'base64'));
    await host.getByRole('button', { name: '공개 QR·코드 보이기' }).click();
    const reveal = await longCode(host, 'long-reveal');
    tastingCodes = { list, reveal, qrPng };
    await noToast(host); await host.screenshot({ path: shotPath('host-share', '20-host-share-tasting'), fullPage: false });

    // 참석자: 사진에서 QR 읽기
    const actx = await newContext(CTX, base); const { page: me, errs } = await ready(actx);
    await me.getByRole('link', { name: '오늘 모임 받기' }).click();
    await me.locator('#code-input').waitFor();
    await noToast(me); await me.screenshot({ path: shotPath('receive', '21-receive') });
    await me.locator('#qr-photo').setInputFiles(qrPng);
    await me.getByRole('heading', { name: '5차 (3월)' }).waitFor();
    await noToast(me); await me.screenshot({ path: shotPath('meeting', '22-meeting-glasses') });
    const items = await me.locator('.glass-item .glass-title').allInnerTexts();
    assert.deepEqual(items, ['잔 1 · 가상 와인 1', '잔 2 (나중에 공개)', '잔 3 · 가상 와인 3']);
    // 잔 1 기록: 이름·종류·날짜 단계는 건너뛴다
    await me.locator('.glass-item').nth(0).getByRole('link', { name: '기록 쓰기' }).click();
    await me.locator('main.step').waitFor();
    assert.equal(await me.locator('main.step').getAttribute('data-step'), 'depth');
    assert.match(await me.locator('.step-glass').innerText(), /가상 와인 1 · 레드/);
    const seen = await writeNote(me, base, { start: (await me.evaluate(() => location.hash)), tannin: '중간', grape: '피노 누아', rating: 4 });
    assert.ok(!seen.includes('name') && !seen.includes('color') && !seen.includes('date'), seen.join(','));
    // 저장 뒤 '다음 잔'은 잔 2
    await me.getByRole('link', { name: '＋ 다음 잔 기록하기' }).click();
    await me.locator('.step-glass').waitFor();
    assert.match(await me.locator('.step-glass').innerText(), /잔 2 \(나중에 공개\) · 화이트/);
    await writeNote(me, base, { start: (await me.evaluate(() => location.hash)), grape: '샤르도네', rating: 3 });
    const notes = await me.evaluate(async () => (await import('./js/db.js')).notes.all());
    const n1 = notes.find((n) => n.glass === 0);
    assert.equal(n1.name, '가상 와인 1'); assert.equal(n1.vintage, '2019'); assert.equal(n1.producer, '가상 양조장'); assert.equal(n1.country, 'fr');
    assert.deepEqual(n1.labelGrapes, ['pinotnoir']); assert.equal(n1.session, '2027-1'); assert.equal(n1.date, '2027-03-05');
    // 새 기록 쓰기(일반)에서 오늘 모임 잔 고르기
    await me.goto(base + '#/new');
    const askResume = me.getByRole('button', { name: '새로 쓰기' });
    if (await askResume.isVisible().catch(() => false)) await askResume.click();
    await me.getByText(/오늘 모임 잔에서 고르기/).waitFor();
    await me.getByRole('button', { name: '잔 3 · 가상 와인 3' }).click();
    await me.locator('.step-glass').waitFor();
    assert.match(await me.locator('.step-glass').innerText(), /가상 와인 3/);
    // 공개 전 잔 기록을 고칠 때는 라벨 정보 단계가 없다(공개 때 채워지므로)
    const pending = (await me.evaluate(async () => (await import('./js/db.js')).notes.all())).find((n) => n.glass === 1);
    await me.goto(base + `#/edit/${pending.id}`);
    assert.equal(await me.locator('main.step').getAttribute('data-step'), 'depth');
    // 비공개 잔 공개 코드 → 기록 이름이 바뀐다
    await receive(me, reveal);
    await me.getByRole('heading', { name: '5차 (3월)' }).waitFor();
    assert.match(await me.locator('.glass-item').nth(1).innerText(), /가상 와인 2/);
    const n2 = (await me.evaluate(async () => (await import('./js/db.js')).notes.all())).find((n) => n.glass === 1);
    assert.equal(n2.name, '가상 와인 2');
    // 모임 잔 기록 고치기: 첫 단계가 라벨 정보이고 이름은 고치지 않는다
    await me.goto(base + `#/edit/${n1.id}`);
    assert.equal(await me.locator('main.step').getAttribute('data-step'), 'label');
    assert.equal(await me.locator('#wine-name').count(), 0);
    assert.equal(await me.locator('#locked-note').count(), 0, '일반 시음에 잠금 안내');
    assert.equal(await me.locator('#vintage').inputValue(), '2019');
    await me.fill('#vintage', '20');
    await me.getByRole('button', { name: '다음', exact: true }).click();
    assert.equal(await me.locator('main.step').getAttribute('data-step'), 'label', '잘못된 빈티지로 넘어감');
    await me.fill('#vintage', '2020');
    await me.getByRole('button', { name: '다음', exact: true }).click();
    assert.equal(await me.locator('main.step').getAttribute('data-step'), 'depth');
    for (let guard = 0; guard < 15; guard++) {
      if (await me.locator('main.step').getAttribute('data-step') === 'comment') { await me.getByRole('button', { name: '저장하기' }).click(); break; }
      await me.getByRole('button', { name: '다음', exact: true }).click();
    }
    await me.getByRole('heading', { name: '저장했어요' }).waitFor();
    const n1b = await me.evaluate(async (id) => (await import('./js/db.js')).notes.get(id), n1.id);
    assert.equal(n1b.vintage, '2020'); assert.equal(n1b.name, '가상 와인 1'); assert.equal(n1b.producer, '가상 양조장');
    // 비교 보기
    await me.goto(base + '#/compare/s:2027-1');
    await me.locator('.compare-table').waitFor();
    const heads = await me.locator('.compare-table thead th').allInnerTexts();
    assert.deepEqual(heads.slice(1), ['가상 와인 1', '가상 와인 2']);
    const rows = await me.locator('.compare-table tbody th').allInnerTexts();
    for (const label of ['당도', '산도', '타닌', '알코올', '바디', '여운', '느낀 향']) assert.ok(rows.includes(label), label);
    await noToast(me); await me.screenshot({ path: shotPath('compare', '23-compare') });
    report.tastingQrVersion = qrVersion;
    assert.deepEqual([...herrs, ...errs], []);
    await hctx.close(); await actx.close();
  });

  // ---------- 블라인드 수료 평가 ----------
  await test('블라인드 수료: 정답 입력(두 단계 허용, 낮음+높음 막기, 수료는 기타 막기) → 짧은 코드로 받기 → 잔 A~E 기록 → 빈 항목 확인 창(취소하면 적용 안 함) → 짧은 정답 코드로 채점·수료 → 이름 공개 → 채점 항목만 잠김', async () => {
    const hctx = await newContext(CTX, base); const { page: host, errs: herrs } = await ready(hctx);
    await hostLogin(host);
    await host.getByRole('button', { name: '＋ 새 회차 만들기' }).click();
    await host.getByRole('radio', { name: /^8차 \(12월\)/ }).click();
    await host.getByRole('radio', { name: '블라인드' }).click();
    await host.locator('#m-cert').check();
    await host.locator('.host-glasses .glass-item').nth(4).waitFor();
    assert.equal(await host.locator('.host-glasses .glass-item').count(), 5);
    // 잔 A: 화면에서 정답 넣기
    await host.locator('.host-glasses .glass-item').nth(0).getByRole('link', { name: '고치기' }).click();
    await host.getByRole('heading', { name: '정답 (블라인드)' }).waitFor();
    assert.equal(await host.locator('#answer-box').getByRole('radio', { name: '기타' }).count(), 0, '수료 평가인데 정답에 기타가 있음');
    await host.getByRole('radio', { name: '레드' }).click();
    await host.fill('#g-name', '가상 와인 A'); await host.locator('#g-name').dispatchEvent('change');
    await host.getByRole('radio', { name: '시라(쉬라즈)' }).click();
    const acid = host.locator('.level-picker[data-scale="acidity"]');
    await acid.getByRole('button', { name: '중간' }).click();
    await acid.getByRole('button', { name: '높음' }).click(); // 두 단계 허용이 꺼져 있으면 바꿔 고른다
    assert.deepEqual(await acid.locator('.choice.selected').allInnerTexts(), ['높음']);
    await acid.locator('#two-acidity').check();
    await acid.getByRole('button', { name: '낮음' }).click();
    await acid.getByText('낮음과 높음은 함께 고를 수 없어요').waitFor();
    assert.deepEqual(await acid.locator('.choice.selected').allInnerTexts(), ['높음']);
    await acid.getByRole('button', { name: '중간' }).click();
    assert.deepEqual(await acid.locator('.choice.selected').allInnerTexts(), ['중간', '높음']);
    await host.locator('.level-picker[data-scale="tannin"]').getByRole('button', { name: '높음' }).click();
    await host.locator('.level-picker[data-scale="body"]').getByRole('button', { name: '묵직함' }).click();
    await noToast(host); await host.locator('#answer-box').scrollIntoViewIfNeeded(); await host.evaluate(() => window.scrollBy(0, -70));
    await host.screenshot({ path: shotPath('host-answers', '24-host-blind-answers') });
    // 화이트로 바꾸면 타닌 칸이 사라진다
    await host.getByRole('radio', { name: '화이트' }).click();
    assert.equal(await host.locator('.level-picker[data-scale="tannin"]').count(), 0);
    await host.getByRole('radio', { name: '레드' }).click();
    await host.locator('.level-picker[data-scale="tannin"]').getByRole('button', { name: '높음' }).click();
    await host.getByRole('button', { name: '저장하고 목록으로' }).click();
    const saved = await host.evaluate(async () => (await (await import('./js/meetings.js')).hostList())[0].glasses[0].ans);
    assert.deepEqual(saved, { grape: 'syrah', acidity: 4, tannin: 2, body: 2 });
    // 나머지 잔 B~E: 저장된 회차를 바로 채움
    await hostPatch(host, {
      1: { color: 'white', name: '가상 와인 B', ans: { grape: 'sauvignonblanc', acidity: 2, tannin: null, body: 0 } },
      2: { color: 'rose', name: '가상 와인 C', ans: { grape: 'pinotnoir', acidity: 2, tannin: null, body: 0 } },
      3: { color: 'red', name: '가상 와인 D', ans: { grape: 'nebbiolo', acidity: 2, tannin: 2, body: 1 } },
      4: { color: 'white', name: '가상 와인 E', ans: { grape: 'chardonnay', acidity: 3, tannin: null, body: 2 } },
    });
    await host.goto(base + '#/host');
    await host.locator('.note-item').first().click();
    await host.getByRole('link', { name: 'QR·코드로 보내기' }).click();
    const setup = await host.locator('#send-list .big-code').innerText();
    await noToast(host); await host.screenshot({ path: shotPath('host-qr', '25-host-blind-qr') });

    // 참석자 둘: 한 명은 잘 맞히고, 한 명은 모두 "중간"
    const run = async (answers) => {
      const ctx = await newContext(CTX, base); const { page, errs, dialogs } = await ready(ctx);
      await receive(page, setup);
      await page.getByRole('heading', { name: '8차 (12월)' }).waitFor();
      assert.match(await page.locator('.notice').first().innerText(), /수료 평가/);
      const titles = await page.locator('.glass-item .glass-title').allInnerTexts();
      assert.deepEqual(titles, ['잔 A · 레드', '잔 B · 화이트', '잔 C · 로제', '잔 D · 레드', '잔 E · 화이트']);
      assert.ok(!/가상 와인/.test(await page.locator('main').innerText()), '공개 전에 와인 이름이 보임');
      const steps = [];
      for (let i = 0; i < 5; i++) {
        steps.push(await writeNote(page, base, { start: `#/new/m/${setup.replace(/-/g, '').slice(2, 6)}/${i}`, ...answers[i], rating: 3 }));
      }
      return { ctx, page, errs, dialogs, steps };
    };
    const good = await run([
      { acidity: '중간', tannin: '높음', body: '묵직함', grape: '시라(쉬라즈)' },
      { acidity: '높음', body: '가벼움', grape: '소비뇽 블랑' },
      { acidity: '높음', body: '가벼움', grape: '피노 누아' },
      { acidity: '높음', tannin: '높음', body: '묵직함', grape: '카베르네 소비뇽' },
      { acidity: '중간', body: '묵직함', grape: '리슬링' },
    ]);
    // 화이트(B, E)·로제(C)는 타닌을 묻지 않는다
    for (const i of [1, 2, 4]) assert.ok(!good.steps[i].includes('tannin'), `잔 ${i} 타닌을 물음`);
    for (const i of [0, 3]) assert.ok(good.steps[i].includes('tannin'));
    for (const st of good.steps) assert.ok(!st.includes('name') && !st.includes('color'));
    const mid = await run(Array.from({ length: 5 }, () => ({ acidity: '중간', tannin: '중간', body: '중간', grape: '시라(쉬라즈)' })));

    // 정답 공개
    await host.getByRole('button', { name: '정답 QR·코드 보이기' }).click();
    const ansCode = await host.locator('#send-answers .big-code').innerText();
    const revealLong = await longCode(host, 'long-answers');
    await noToast(host); await host.screenshot({ path: shotPath('host-reveal', '26-host-blind-reveal'), fullPage: true });

    const BLANK_MSG = '답하지 않은 항목은 틀림으로 계산돼요. 그래도 채점할까요?';
    // 빈 항목 확인 창: 잔 A만 품종 없이 쓰고 나머지 잔은 쓰지 않은 참석자
    {
      const bctx = await newContext(CTX, base); const b = await ready(bctx);
      await receive(b.page, setup);
      await b.page.getByRole('heading', { name: '8차 (12월)' }).waitFor();
      const key = setup.replace(/-/g, '').slice(2, 6);
      await writeNote(b.page, base, { start: `#/new/m/${key}/0`, acidity: '중간', tannin: '높음', body: '묵직함', rating: 3 });
      b.dismissNext();
      await receive(b.page, ansCode);
      await b.page.waitForFunction((k) => location.hash === `#/meeting/${k}`, key);
      await b.page.getByRole('heading', { name: '8차 (12월)' }).waitFor();
      assert.deepEqual(b.dialogs, [BLANK_MSG]);
      const before = await b.page.evaluate(async (k) => (await (await import('./js/meetings.js')).getMeeting(k)), key);
      assert.ok(!before.result && !before.answers, '취소했는데 정답이 적용됨');
      // 다시 받고 확인하면 채점된다(빈 칸은 틀림)
      await receive(b.page, ansCode);
      await b.page.getByRole('heading', { name: '블라인드 결과가 나왔어요' }).waitFor();
      assert.deepEqual(b.dialogs, [BLANK_MSG, BLANK_MSG]);
      const after = await b.page.evaluate(async (k) => (await (await import('./js/meetings.js')).getMeeting(k)).result, key);
      assert.equal(after.grapes, 0); assert.ok(after.correct <= 3);
      // 이미 채점한 뒤에 같은 정답이 다시 와도 묻지 않는다
      await receive(b.page, ansCode);
      await b.page.getByRole('heading', { name: '블라인드 결과가 나왔어요' }).waitFor();
      assert.equal(b.dialogs.length, 2);
      assert.deepEqual(b.errs, []);
      await bctx.close();
    }

    await receive(good.page, ansCode);
    await good.page.getByRole('heading', { name: '축하해요! 수료 기준을 넘었어요' }).waitFor();
    // 모두 답한 참석자에게는 빈 항목 확인 창이 뜨지 않는다(화이트·로제 타닌은 빈 칸으로 세지 않음)
    assert.ok(!good.dialogs.includes(BLANK_MSG), '빈 항목이 없는데 확인 창이 뜸');
    const box = await good.page.locator('.score-box').innerText();
    // 구조 12항목 중 A산도(두 단계)·A타닌·A바디·B산·B바디·C산·C바디·D산·D타닌 맞음, D바디 틀림, E산도(낮음·중간 허용, 중간) 맞음, E바디 맞음 → 11/12
    assert.match(box, /구조 점수 92%/); assert.match(box, /11 \/ 12/); assert.match(box, /맞힌 품종 3 \/ 5잔/);
    assert.match(await good.page.locator('.result-glass').first().innerText(), /중간 또는 높음/);
    await noToast(good.page); await good.page.screenshot({ path: shotPath('blind-result', '27-blind-result-certified'), fullPage: true });
    // 수료 카드 이미지
    await good.page.getByRole('button', { name: '사진으로 저장하기' }).waitFor();
    const card = await good.page.evaluate(async () => {
      const { blindCard } = await import('./js/share.js');
      const { getMeeting } = await import('./js/meetings.js');
      const m = (await (await import('./js/meetings.js')).listMeetings())[0];
      const b = await blindCard(await getMeeting(m.key), m.result);
      return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
    });
    fs.writeFileSync(shotPath('certificate-card', '29-certificate-card'), Buffer.from(card.split(',')[1], 'base64'));

    await receive(mid.page, ansCode);
    await mid.page.getByRole('heading', { name: '블라인드 결과가 나왔어요' }).waitFor();
    const midBox = await mid.page.locator('.score-box').innerText();
    const [, c, t] = midBox.match(/\((\d+) \/ (\d+)항목\)/).map(Number);
    assert.ok(c * 10 < t * 7, midBox);
    assert.ok(!/실패|탈락|떨어/.test(await mid.page.locator('main').innerText()), '낙담시키는 표현');
    assert.ok(await mid.page.getByRole('button', { name: '이게 뭐예요?' }).count() > 0, '틀린 항목의 설명 버튼 없음');
    await noToast(mid.page); await mid.page.screenshot({ path: shotPath('blind-result-under', '28-blind-result-under'), fullPage: true });

    // 같은 정답을 다시 넣어도 다시 채점하지 않고, 이름은 긴 코드로 채워진다
    await receive(good.page, revealLong);
    await good.page.getByRole('heading', { name: /축하해요/ }).waitFor();
    const notes = await good.page.evaluate(async () => (await import('./js/db.js')).notes.all());
    assert.deepEqual(notes.map((n) => n.name).sort(), ['가상 와인 A', '가상 와인 B', '가상 와인 C', '가상 와인 D', '가상 와인 E']);
    const a = notes.find((n) => n.glass === 0);
    await good.page.goto(base + `#/note/${a.id}`);
    await good.page.getByRole('heading', { name: '가상 와인 A' }).waitFor();
    assert.match(await good.page.locator('main').innerText(), /실제 품종\s*시라/);
    assert.equal(await good.page.locator('#locked-note').innerText(), '정답을 받은 뒤에는 산도·타닌·바디·품종을 고칠 수 없어요.');
    // 채점 항목(산도·타닌·바디·품종)만 잠긴다: 고치기에서 그 단계가 없고, 라벨 정보와 나머지는 고칠 수 있다
    const resultBefore = await good.page.evaluate(async () => (await (await import('./js/meetings.js')).listMeetings())[0].result);
    await good.page.getByRole('link', { name: '고치기' }).click();
    const editSteps = [];
    for (let guard = 0; guard < 20; guard++) {
      const step = await good.page.locator('main.step').getAttribute('data-step');
      editSteps.push(step);
      if (step === 'label') {
        assert.equal(await good.page.locator('#locked-note').innerText(), '정답을 받은 뒤에는 산도·타닌·바디·품종을 고칠 수 없어요.');
        assert.equal(await good.page.locator('#wine-name').count(), 0, '이름 칸이 있음');
        await good.page.fill('#producer', '가상 생산자 수정');
      }
      if (step === 'finish') await good.page.getByRole('radio', { name: '김', exact: true }).click();
      if (step === 'comment') {
        await good.page.fill('#comment', '채점 뒤에 고친 소감');
        await good.page.getByRole('button', { name: '저장하기' }).click();
        await good.page.getByRole('heading', { name: '저장했어요' }).waitFor();
        break;
      }
      await good.page.getByRole('button', { name: '다음', exact: true }).click();
    }
    assert.deepEqual(editSteps, ['label', 'depth', 'hue', 'noseIntensity', 'aromas', 'sweetness', 'alcohol', 'finish', 'food', 'comment']);
    const edited = await good.page.evaluate(async (id) => (await import('./js/db.js')).notes.get(id), a.id);
    assert.equal(edited.producer, '가상 생산자 수정'); assert.equal(edited.comment, '채점 뒤에 고친 소감'); assert.equal(edited.finish, 2);
    for (const k of ['acidity', 'tannin', 'body', 'grape', 'name']) assert.deepEqual(edited[k], a[k], `${k}가 바뀜`);
    const resultAfter = await good.page.evaluate(async () => (await (await import('./js/meetings.js')).listMeetings())[0].result);
    assert.deepEqual({ ...resultAfter, at: 0 }, { ...resultBefore, at: 0 }, '고친 뒤 점수가 바뀜');
    // 주소로 직접 고치기에 들어가도 채점 단계는 나오지 않는다
    await good.page.goto(base + `#/edit/${a.id}`);
    assert.equal(await good.page.locator('main.step').getAttribute('data-step'), 'label');
    // 연습 블라인드(수료 끔)는 연습으로만 채점
    assert.deepEqual([...herrs, ...good.errs, ...mid.errs], []);
    await hctx.close(); await good.ctx.close(); await mid.ctx.close();
  });

  // ---------- 구조 보정 키트 ----------
  await test('키트: 연습 1은 고르면 바로 설명, 연습 2는 제출 전에는 코드 칸이 없고, 제출한 답은 고칠 수 없으며 배치 코드로 채점한다', async () => {
    const hctx = await newContext(CTX, base); const { page: host, errs: herrs } = await ready(hctx);
    await hostLogin(host);
    await host.getByRole('button', { name: '＋ 새 회차 만들기' }).click();
    await host.getByRole('radio', { name: '구조 보정 키트' }).click();
    await host.getByRole('heading', { name: '연습 2 컵 배치' }).waitFor();
    const before = await host.locator('.kit-summary').first().innerText();
    await host.getByRole('button', { name: '무작위 배치' }).click();
    await host.waitForFunction((b) => document.querySelector('.kit-summary').innerText !== b, before);
    const perm = await host.evaluate(async () => (await (await import('./js/meetings.js')).hostList())[0].kitPerm);
    await noToast(host); await host.screenshot({ path: shotPath('host-kit', '30-host-kit'), fullPage: true });
    await host.getByRole('link', { name: 'QR·코드로 보내기' }).click();
    const setup = await host.locator('#send-list .big-code').innerText();
    await host.getByRole('button', { name: '배치 코드 보이기' }).click();
    const kitCode = await host.locator('#send-kit .big-code').innerText();

    const ctx = await newContext(CTX, base); const { page, errs } = await ready(ctx);
    await receive(page, setup);
    await page.getByRole('link', { name: '연습 1 · 순서대로' }).click();
    const answers1 = ['산도가 올라갔어요', '단맛이 올라갔어요', '타닌(떫은맛)이 올라갔어요', '알코올이 올라갔어요'];
    for (const a of answers1) {
      await page.getByRole('radio', { name: a }).click();
      await page.locator('.notice').waitFor();
      await page.getByRole('button', { name: /다음 컵|결과 보기/ }).click();
    }
    await page.getByRole('heading', { name: '연습 1을 마쳤어요' }).waitFor();
    assert.match(await page.locator('.lead').innerText(), /2컵/);
    await page.getByRole('link', { name: '연습 2 · 섞어서 맞히기로' }).click();
    await page.getByRole('heading', { name: '연습 2 · 섞어서 맞히기' }).waitFor();
    assert.equal(await page.locator('#kit-code').count(), 0, '제출 전에 코드 칸이 보임');
    // 잘못된 순서로 제출해도 되지만, 하나라도 비면 막는다
    await page.getByRole('button', { name: '답 제출하기' }).click();
    await page.getByText('네 컵 모두 골라 주세요.').waitFor();
    const mine = [perm[0], perm[1], perm[3], perm[2]]; // 둘 맞고 둘 틀림
    const label = ['산도가 올라갔어요', '단맛이 올라갔어요', '알코올이 올라갔어요', '타닌(떫은맛)이 올라갔어요'];
    for (let i = 0; i < 4; i++) {
      await page.locator('.kit-cup').nth(i).getByRole('radio', { name: label[mine[i]] }).click();
      await page.locator('.kit-cup').nth(i).locator('.choice.selected').waitFor();
    }
    await page.getByRole('button', { name: '답 제출하기' }).click();
    await page.locator('#kit-code').waitFor();
    assert.equal(await page.locator('.kit-cup .choice:not([disabled])').count(), 0, '제출한 답을 고칠 수 있음');
    // 잘못된 코드
    await page.fill('#kit-code', '3199-00');
    await page.getByRole('button', { name: '채점하기' }).click();
    await page.getByText(/코드가 잘렸거나/).waitFor();
    await page.fill('#kit-code', setup); // 키트 코드가 아닌 것
    await page.getByRole('button', { name: '채점하기' }).click();
    await page.getByText('키트 배치 코드가 아니에요. 주최자에게 다시 확인해 주세요.').waitFor();
    await page.fill('#kit-code', kitCode);
    await page.getByRole('button', { name: '채점하기' }).click();
    await page.getByRole('heading', { name: '결과: 네 컵 중 2컵' }).waitFor();
    await noToast(page); await page.screenshot({ path: shotPath('kit-result', '31-kit-practice2-result'), fullPage: true });
    await page.getByRole('link', { name: '결과 카드 보관하기' }).click();
    await page.getByRole('heading', { name: '키트 결과 카드' }).waitFor();
    assert.deepEqual([...herrs, ...errs], []);
    await hctx.close(); await ctx.close();
  });

  await test('카메라를 쓸 수 없어도 코드 넣기·사진에서 QR 읽기로 똑같이 받을 수 있다는 안내가 나온다', async () => {
    const ctx = await newContext(CTX, base); const { page, errs } = await ready(ctx);
    await page.goto(base + '#/receive');
    assert.match(await page.locator('main').innerText(), /카메라 영상은 휴대폰 안에서만 읽고, 저장하거나 보내지 않아요/);
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')); });
    await page.getByRole('button', { name: 'QR 찍기' }).click();
    await page.getByText(/카메라를 쓸 수 없어요/).waitFor();
    await receive(page, tastingCodes ? tastingCodes.list : '');
    await page.getByRole('heading', { name: '5차 (3월)' }).waitFor();
    // 모임이 없는 휴대폰에 정답 코드
    const ctx2 = await newContext(CTX, base); const { page: p2 } = await ready(ctx2);
    await receive(p2, tastingCodes.reveal);
    await p2.getByText(/이 코드에 맞는 모임이 이 휴대폰에 없어요/).waitFor();
    assert.deepEqual(errs, []);
    await ctx.close(); await ctx2.close();
  });

  await new Promise((r) => server.close(r));
  fs.writeFileSync(path.join(tmp, 'meeting-report.json'), JSON.stringify(report, null, 1));
  console.log('모임 모드 보고:', JSON.stringify(report));
};
