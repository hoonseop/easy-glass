// QR 만들기(qrcode-generator)와 읽기(jsQR). 모두 휴대폰 안에서만 처리한다.
// 카메라 영상과 고른 사진은 화면에 그려 읽기만 하고, 저장하거나 어디로도 보내지 않는다.
import qrcode from '../vendor/qrcode-generator/qrcode.mjs';
import { toQrBytes } from './codec.js';

// 휴대폰 화면에 띄워 다른 휴대폰으로 찍기 좋은 크기의 한계(버전 20 = 97칸, 오류 정정 L에서 858바이트).
// 칸이 많을수록 한 칸이 작아져 어두운 곳이나 오래된 카메라에서 잘 읽히지 않는다.
// 이보다 크면 QR을 만들지 않고 코드로 보내도록 안내한다(docs/requirements.md 'QR 상한').
export const MAX_QR_VERSION = 20;

// 이 글이 QR 상한 안에 들어가는지
export function fitsQr(text) {
  const m = qrMatrix(text);
  return !!m && m.version <= MAX_QR_VERSION;
}

export function qrMatrix(text) {
  for (const level of ['M', 'L']) {
    try {
      const qr = qrcode(0, level);
      qr.addData(toQrBytes(text), 'Byte');
      qr.make();
      const version = (qr.getModuleCount() - 17) / 4;
      if (level === 'M' && version > 12) continue; // 큰 QR은 오류 정정을 낮춰 칸 수를 줄인다
      return { qr, version, modules: qr.getModuleCount(), level };
    } catch (e) { /* 너무 큼: 다음 단계로 */ }
  }
  return null;
}

export function qrCanvas(text, px = 720) {
  const m = qrMatrix(text);
  if (!m) return null;
  const quiet = 4;
  const cells = m.modules + quiet * 2;
  const scale = Math.max(2, Math.floor(px / cells));
  const c = document.createElement('canvas');
  c.width = c.height = cells * scale;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#000';
  for (let r = 0; r < m.modules; r++) for (let col = 0; col < m.modules; col++) {
    if (m.qr.isDark(r, col)) ctx.fillRect((col + quiet) * scale, (r + quiet) * scale, scale, scale);
  }
  c.dataset.version = String(m.version);
  return c;
}

// jsQR은 필요할 때만 불러온다(앱 시작을 가볍게)
let jsqrPromise = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrPromise) {
    jsqrPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './vendor/jsqr/jsQR.js';
      s.onload = () => resolve(window.jsQR);
      s.onerror = () => { jsqrPromise = null; reject(new Error('jsQR')); };
      document.head.append(s);
    });
  }
  return jsqrPromise;
}

function decodeBytes(result) {
  if (!result) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(result.binaryData)); } catch (e) { return result.data; }
}

export async function readImageData(img) {
  const jsQR = await loadJsQR();
  return decodeBytes(jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' }));
}

// 사진에서 QR 읽기: 여러 크기로 시도한다
export async function readQrFromFile(file) {
  const jsQR = await loadJsQR();
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i); i.onerror = reject; i.src = url;
    });
    for (const max of [1600, 1000, 2400, 700]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k); const hgt = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = hgt;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, hgt);
      const text = decodeBytes(jsQR(ctx.getImageData(0, 0, w, hgt).data, w, hgt, { inversionAttempts: 'attemptBoth' }));
      if (text) return text;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 카메라로 읽기. onFound(text)가 true를 돌려주면 멈춘다. stop()으로 끝낸다.
export async function startCameraScan(video, onFound) {
  const jsQR = await loadJsQR();
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d', { willReadFrequently: true });
  let running = true;
  const stop = () => {
    running = false;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const tick = async () => {
    if (!running) return;
    if (video.readyState >= 2 && video.videoWidth) {
      const k = Math.min(1, 800 / video.videoWidth);
      c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, c.width, c.height);
      const text = decodeBytes(jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' }));
      if (text && (await onFound(text))) { stop(); return; }
    }
    setTimeout(tick, 150);
  };
  tick();
  return stop;
}
