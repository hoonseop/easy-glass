// 사진(라벨 사진, 모임 별도 사진). 각자 휴대폰의 IndexedDB에만 저장하고, QR·코드에는 넣지 않는다.
// 붙일 때 캔버스에 다시 그려 JPEG로 저장한다: 긴 변 1280px, 품질 0.8.
// 다시 그린 그림에는 원본의 사진 정보(EXIF: 촬영 위치, 기기, 시각 등)가 들어가지 않는다.
// 휴대폰 방향 정보는 그릴 때 반영해서, 눕거나 뒤집힌 사진이 바로 선다.
import { tx } from './db.js';

export const MAX_SIDE = 1280;
export const QUALITY = 0.8;
export const SLOTS = { front: '앞 라벨', back: '뒤 라벨', extra: '별도 사진' };

export const noteOwner = (id) => `note:${id}`;
export const meetingOwner = (key) => `meeting:${key}`;
export const photoId = (owner, slot) => `${owner}:${slot}`;

export class PhotoError extends Error {}

// 방향 정보를 반영해 그림을 연다. createImageBitmap이 없거나 실패하면 <img>로(요즘 브라우저는 <img>도 방향을 반영한다).
async function openImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* 아래로 */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

// 파일 → { blob(JPEG), w, h }
export async function processImage(file) {
  let src;
  try { src = await openImage(file); } catch (e) { throw new PhotoError('사진을 열 수 없어요. 다른 사진으로 해 주세요.'); }
  const sw = src.width || src.naturalWidth; const sh = src.height || src.naturalHeight;
  if (!sw || !sh) throw new PhotoError('사진을 열 수 없어요. 다른 사진으로 해 주세요.');
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)); const h = Math.max(1, Math.round(sh * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; // 투명한 그림(PNG)은 흰 바탕으로
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  if (src.close) src.close();
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', QUALITY));
  if (!blob) throw new PhotoError('사진을 열 수 없어요. 다른 사진으로 해 주세요.');
  return { blob, w, h };
}

// ---------- 저장소 ----------
export async function putPhoto(owner, slot, { blob, w, h }) {
  const rec = { id: photoId(owner, slot), owner, slot, blob, w, h, type: blob.type || 'image/jpeg', createdAt: Date.now() };
  try {
    await tx('photos', 'readwrite', (s) => s.put(rec));
  } catch (e) {
    // 저장 공간이 부족하면 QuotaExceededError. 기록은 이미 저장된 뒤라 지켜진다.
    throw new PhotoError('사진을 저장하지 못했어요. 휴대폰 저장 공간을 확인해 주세요.');
  }
  return rec;
}
// 되살리기용: 이미 만든 기록을 그대로 넣는다
export const putPhotoRecord = (rec) => tx('photos', 'readwrite', (s) => s.put(rec));
export const getPhotoById = (id) => tx('photos', 'readonly', (s) => s.get(id)).then((r) => r || null);
export const getPhoto = (owner, slot) => tx('photos', 'readonly', (s) => s.get(photoId(owner, slot))).then((r) => r || null);
export const removePhoto = (owner, slot) => tx('photos', 'readwrite', (s) => s.delete(photoId(owner, slot)));
export const photosOf = (owner) => tx('photos', 'readonly', (s) => s.index('owner').getAll(owner)).then((l) => l || []);
export const allPhotos = () => tx('photos', 'readonly', (s) => s.getAll()).then((l) => l || []);
export async function removeOwner(owner) {
  const keys = await tx('photos', 'readonly', (s) => s.index('owner').getAllKeys(owner));
  for (const k of keys || []) await tx('photos', 'readwrite', (s) => s.delete(k));
}

// 기록의 사진 { front, back } (없으면 null)
export async function notePhotos(noteId) {
  const list = await photosOf(noteOwner(noteId));
  return { front: list.find((p) => p.slot === 'front') || null, back: list.find((p) => p.slot === 'back') || null };
}

// 썸네일·목록용: 앞 라벨, 없으면 뒤 라벨
export const firstPhoto = (ph) => ph.front || ph.back || null;

// 그림 요소. 다 그려지면 임시 주소를 풀어 준다.
export function photoImg(rec, attrs = {}) {
  const img = document.createElement('img');
  const u = URL.createObjectURL(rec.blob);
  img.addEventListener('load', () => URL.revokeObjectURL(u), { once: true });
  img.addEventListener('error', () => URL.revokeObjectURL(u), { once: true });
  for (const [k, v] of Object.entries(attrs)) img.setAttribute(k, v);
  img.src = u;
  return img;
}
