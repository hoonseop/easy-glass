// 모임 정보를 QR·코드에 담고 꺼내기. 서버 없이 이 글자들만 오간다.
//
// 본문 P = 'EG' + 형식버전(2) + 종류 + 내용 + '|' + 검사값(CRC32, 16진수 8자리)
//   종류 L: 모임 목록(이름, 날짜, 테마, 소개, 잔 목록. 잔 순서 = 서브 순서)   R: 나중에 공개하는 잔의 와인 정보
// 형식 2의 내용은 QR 버전 20 안에 8잔과 소개를 담으려고 JSON 대신 구분 글자로 짧게 쓴다.
//   칸 구분 US(\x1f), 잔 구분 RS(\x1e), 품종 구분 GS(\x1d), 추천 품종은 STX(\x02)+a~l 한 글자.
//   L: 열쇠 US 이름 US 날짜(YYYYMMDD) US 테마 US 소개 { RS 색번호 공개여부(0|1) 와인이름 US 빈티지 US 생산자 US 산지 US 품종 }
//   R: 열쇠 { RS 잔번호 US 와인이름 US 빈티지 US 생산자 US 산지 US 품종 }
// 형식 1(JSON, 0.1.0)도 계속 읽는다.
// QR에는 P를 그대로(UTF-8) 담고, 코드는 'EGB' + base64url(P) 로 만든다(채팅에서 깨지지 않는 글자만).
// 와인 목록은 이 파일에 없다. 모임 당일 주최자 휴대폰에서 만들어진다.

import { COLORS } from './labels.js';
import { cleanGrapes, GRAPE_SUGGESTIONS } from './note-model.js';

export const CODE_VERSION = 2;
// 모임 소개 글자 수 한도(docs/requirements.md 'QR 한계 측정')
export const THEME_MAX = 30;
export const INTRO_MAX = 100;
const US = '\x1f', RS = '\x1e', GS = '\x1d', SUG = '\x02';
const PREFIX = 'EG';
const LONG = 'EGB';

export class CodeError extends Error {}
const ERR = {
  bad: '코드를 읽을 수 없어요. 주최자가 보여 준 코드인지 확인해 주세요.',
  broken: '코드가 잘렸거나 글자가 바뀌었어요. 처음부터 끝까지 다시 넣어 주세요.',
  version: '다른 버전의 코드예요. 설정 → 그 밖의 기능 → 새 버전 확인하기로 앱을 새로 바꾼 뒤 다시 해 주세요.',
};

// ---------- 공통 ----------
let crcTable = null;
export function crc32(str) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  const bytes = new TextEncoder().encode(str);
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function b64urlEncode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

// QR 라이브러리는 글자를 1바이트씩 넣으므로, 한글은 UTF-8 바이트 글자로 바꿔 넘긴다.
export function toQrBytes(str) {
  let bin = '';
  for (const b of new TextEncoder().encode(str)) bin += String.fromCharCode(b);
  return bin;
}

const colorIndex = (id) => COLORS.findIndex((c) => c.id === id);
const colorAt = (i) => COLORS[i]?.id ?? null;

function wrap(kind, content) {
  const body = `${PREFIX}${CODE_VERSION}${kind}${content}`;
  return `${body}|${crc32(body)}`;
}

// 사용자가 쓴 글에서 구분 글자로 쓰는 제어 글자를 지운다(줄바꿈은 남김)
const clean = (v) => String(v ?? '').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '');
const packGrapes = (list) => (list || []).map((x) => {
  const i = GRAPE_SUGGESTIONS.indexOf(x);
  return i >= 0 ? SUG + String.fromCharCode(97 + i) : clean(x);
}).join(GS);
const unpackGrapes = (s) => (s ? s.split(GS).map((x) => (x[0] === SUG ? GRAPE_SUGGESTIONS[x.charCodeAt(1) - 97] || '' : x)) : []);
const packLabel = (g) => [clean(g.name), clean(g.vintage), clean(g.producer), clean(g.region), packGrapes(g.grapes)].join(US).replace(/\x1f+$/, '');

export function toLongCode(payloadText) {
  return LONG + b64urlEncode(payloadText);
}

// 모임 목록. 나중에 공개하는 잔은 색과 '나중에 공개' 표시만 담는다.
export function encodeList(m) {
  const head = [m.key, clean(m.label), String(m.date || '').replace(/-/g, ''), clean(m.theme), clean(m.intro)].join(US).replace(/\x1f+$/, '');
  const gl = (m.glasses || []).map((g) => {
    const c = g.color ? colorIndex(g.color) : -1;
    const ch = c >= 0 ? String(c) : 'x';
    return g.hidden ? ch + '1' : ch + '0' + packLabel(g);
  });
  return wrap('L', [head, ...gl].join(RS));
}

// 공개: 나중에 공개하는 잔의 와인 정보. only(잔 번호 목록)를 주면 그 잔만 담는다.
export function encodeReveal(m, only = null) {
  const parts = [m.key];
  m.glasses.forEach((g, i) => {
    if (!g.hidden) return;
    if (only && !only.includes(i)) return;
    parts.push(i + US + packLabel(g));
  });
  return wrap('R', parts.join(RS));
}

function parse(text) {
  const bar = text.lastIndexOf('|');
  if (bar < 0) throw new CodeError(ERR.bad);
  const body = text.slice(0, bar);
  const check = text.slice(bar + 1).trim().toLowerCase();
  if (!/^EG\d/.test(body)) throw new CodeError(ERR.bad);
  const ver = Number(body[2]);
  if (crc32(body) !== check) throw new CodeError(ERR.broken);
  if (ver !== CODE_VERSION && ver !== 1) throw new CodeError(ERR.version);
  const kind = body[3];
  if (ver === 2) {
    const parts = body.slice(4).split(RS);
    if (kind === 'L') return { kind: 'list', meeting: listFromParts(parts) };
    if (kind === 'R') return { kind: 'reveal', reveal: revealFromParts(parts) };
    throw new CodeError(ERR.version);
  }
  let obj;
  try { obj = JSON.parse(body.slice(4)); } catch (e) { throw new CodeError(ERR.bad); }
  if (kind === 'L') return { kind: 'list', meeting: listFromObj(obj) };
  if (kind === 'R') return { kind: 'reveal', reveal: revealFromObj(obj) };
  throw new CodeError(ERR.version);
}

const str = (v, max = 80) => (typeof v === 'string' ? v.slice(0, max) : '');
const glassLabel = (arr) => ({
  name: str(arr[0], 60), vintage: str(arr[1], 4), producer: str(arr[2], 60), region: str(arr[3], 40), grapes: cleanGrapes(arr[4]),
});

function listFromParts(parts) {
  const [k, n, d, t, i] = parts[0].split(US);
  const gl = parts.slice(1);
  if (!/^\d{4}$/.test(k || '') || gl.length > 12) throw new CodeError(ERR.bad);
  const glasses = gl.map((p) => {
    if (p.length < 2 || !/^[0-9x]$/.test(p[0])) throw new CodeError(ERR.bad);
    const g = { color: p[0] === 'x' ? null : colorAt(Number(p[0])), hidden: p[1] === '1' };
    if (!g.hidden) Object.assign(g, labelFromStr(p.slice(2)));
    return g;
  });
  const date = /^\d{8}$/.test(d || '') ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : '';
  return { key: k, label: str(n, 40), date, theme: str(t, THEME_MAX), intro: str(i, INTRO_MAX), glasses };
}

function labelFromStr(s) {
  const f = s.split(US);
  return glassLabel([f[0], f[1], f[2], f[3], unpackGrapes(f[4])]);
}

function revealFromParts(parts) {
  if (!/^\d{4}$/.test(parts[0] || '')) throw new CodeError(ERR.bad);
  const r = { key: parts[0], wines: {} };
  for (const p of parts.slice(1)) {
    const cut = p.indexOf(US);
    const idx = Number(cut < 0 ? p : p.slice(0, cut));
    if (Number.isInteger(idx) && idx >= 0 && idx < 12) r.wines[idx] = labelFromStr(cut < 0 ? '' : p.slice(cut + 1));
  }
  return r;
}

function listFromObj(o) {
  if (!o || !/^\d{4}$/.test(String(o.k)) || !Array.isArray(o.g) || o.g.length > 12) throw new CodeError(ERR.bad);
  const glasses = o.g.map((a) => {
    if (!Array.isArray(a) || !Number.isInteger(a[0])) throw new CodeError(ERR.bad);
    const g = { color: colorAt(a[0]), hidden: a[1] === 1 };
    if (!g.hidden) Object.assign(g, glassLabel(a.slice(2)));
    return g;
  });
  return { key: String(o.k), label: str(o.n, 40), date: /^\d{4}-\d\d-\d\d$/.test(o.d) ? o.d : '', theme: str(o.t, THEME_MAX), intro: str(o.i, INTRO_MAX), glasses };
}

function revealFromObj(o) {
  if (!o || !/^\d{4}$/.test(String(o.k))) throw new CodeError(ERR.bad);
  const r = { key: String(o.k), wines: {} };
  for (const w of o.w || []) if (Array.isArray(w) && Number.isInteger(w[0])) r.wines[w[0]] = glassLabel(w.slice(1));
  return r;
}

// 붙여 넣거나 찍은 글자에서 코드를 찾아 읽는다.
export function decodeAny(text) {
  const t = String(text || '').trim();
  if (!t) throw new CodeError('코드를 넣어 주세요.');
  // 코드: 채팅에서 복사하면 앞뒤에 다른 글이 붙을 수 있다
  const long = t.match(/EGB[A-Za-z0-9_-]{8,}/);
  if (long) {
    let inner;
    try { inner = b64urlDecode(long[0].slice(3)); } catch (e) { throw new CodeError(ERR.broken); }
    return parse(inner);
  }
  if (/^EG\d/.test(t)) return parse(t);
  throw new CodeError(ERR.bad);
}
