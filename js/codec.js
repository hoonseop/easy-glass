// 모임 정보를 QR·코드에 담고 꺼내기. 서버 없이 이 글자들만 오간다.
//
// 본문 P = 'EG' + 형식버전(1) + 종류 + JSON + '|' + 검사값(CRC32, 16진수 8자리)
//   종류 L: 모임 목록(이름, 날짜, 잔 목록)   R: 나중에 공개하는 잔의 와인 정보
// QR에는 P를 그대로(UTF-8) 담고, 코드는 'EGB' + base64url(P) 로 만든다(채팅에서 깨지지 않는 글자만).
// 와인 목록은 이 파일에 없다. 모임 당일 주최자 휴대폰에서 만들어진다.

import { COLORS } from './labels.js';
import { cleanGrapes } from './note-model.js';

export const CODE_VERSION = 1;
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

function wrap(kind, obj) {
  const body = `${PREFIX}${CODE_VERSION}${kind}${JSON.stringify(obj)}`;
  return `${body}|${crc32(body)}`;
}

export function toLongCode(payloadText) {
  return LONG + b64urlEncode(payloadText);
}

// 빈 값은 뒤에서부터 잘라 짧게
function trimTail(arr) {
  const a = [...arr];
  while (a.length && (a[a.length - 1] === '' || a[a.length - 1] === null || a[a.length - 1] === undefined || (Array.isArray(a[a.length - 1]) && !a[a.length - 1].length))) a.pop();
  return a;
}

const labelOf = (g) => [g.name || '', g.vintage || '', g.producer || '', g.region || '', g.grapes || []];

// 모임 목록. 나중에 공개하는 잔은 색과 '나중에 공개' 표시만 담는다.
export function encodeList(m) {
  const obj = { k: m.key, n: m.label || '', d: m.date || '' };
  obj.g = (m.glasses || []).map((g) => {
    const c = g.color ? colorIndex(g.color) : -1;
    if (g.hidden) return [c, 1];
    return trimTail([c, 0, ...labelOf(g)]);
  });
  return wrap('L', obj);
}

// 공개: 나중에 공개하는 잔의 와인 정보
export function encodeReveal(m) {
  const obj = { k: m.key };
  obj.w = m.glasses.map((g, i) => (g.hidden ? [i, ...trimTail(labelOf(g))] : null)).filter(Boolean);
  return wrap('R', obj);
}

function parse(text) {
  const bar = text.lastIndexOf('|');
  if (bar < 0) throw new CodeError(ERR.bad);
  const body = text.slice(0, bar);
  const check = text.slice(bar + 1).trim().toLowerCase();
  if (!/^EG\d/.test(body)) throw new CodeError(ERR.bad);
  const ver = Number(body[2]);
  if (crc32(body) !== check) throw new CodeError(ERR.broken);
  if (ver !== CODE_VERSION) throw new CodeError(ERR.version);
  const kind = body[3];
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

function listFromObj(o) {
  if (!o || !/^\d{4}$/.test(String(o.k)) || !Array.isArray(o.g) || o.g.length > 12) throw new CodeError(ERR.bad);
  const glasses = o.g.map((a) => {
    if (!Array.isArray(a) || !Number.isInteger(a[0])) throw new CodeError(ERR.bad);
    const g = { color: colorAt(a[0]), hidden: a[1] === 1 };
    if (!g.hidden) Object.assign(g, glassLabel(a.slice(2)));
    return g;
  });
  return { key: String(o.k), label: str(o.n, 40), date: /^\d{4}-\d\d-\d\d$/.test(o.d) ? o.d : '', glasses };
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
