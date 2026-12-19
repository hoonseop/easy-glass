// 휴대폰 종류와 실행 환경 알아보기 (기기 안에서만 판단하고 어디에도 보내지 않는다)
import { detectInApp } from './inapp-rules.js';

const ua = navigator.userAgent || '';

export const userAgent = ua;
export const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isSamsungBrowser = /SamsungBrowser/i.test(ua);

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

// 앱 안 브라우저(당근 채팅에서 링크를 눌렀을 때 등)인지
export function inApp() {
  return detectInApp(ua, { standalone: isStandalone() });
}

// 아이폰의 브라우저(사파리·크롬 등 모두)처럼 '홈 화면 추가'를 하지 않으면 기록이 지워질 수 있는 환경
export function isIOSBrowser() {
  return isIOS && !isStandalone();
}

// 의견 보내기 글에 넣는 휴대폰·브라우저 이름.
// 요즘 브라우저는 기종 이름을 숨겨서, 안드로이드는 모두 '갤럭시'로 적는다(참석자 대부분).
export function phoneLabel() {
  if (isIOS) return '아이폰';
  if (isAndroid) return '갤럭시';
  return '기타';
}
export function browserLabel() {
  const ia = inApp();
  if (ia.inapp) return ia.app === 'daangn' ? '당근 앱 안' : '앱 안 브라우저';
  if (isSamsungBrowser) return '삼성 인터넷';
  if (/CriOS/.test(ua)) return '크롬';
  if (/FxiOS|EdgiOS|OPiOS|OPT\/|Whale|NAVER|GSA\//i.test(ua)) return '기타';
  if (isIOS) return /Version\/[\d.]+.*Safari/.test(ua) ? '사파리' : '기타';
  if (/Edg\/|EdgA\/|OPR\/|Firefox\//.test(ua)) return '기타';
  if (/Chrome\/\d/.test(ua)) return '크롬';
  if (/Version\/[\d.]+.*Safari/.test(ua)) return '사파리';
  return '기타';
}

// 기본 브라우저로 옮길 때 복사해 주는 주소: 해시를 뗀 앱 기본 주소(…/easy-glass/)
export function appBaseUrl() {
  return new URL('./', location.href).href;
}

// 안드로이드 크롬의 '홈 화면에 추가' 창
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
});
export function canPromptInstall() { return !!installEvent; }
export async function promptInstall() {
  if (!installEvent) return false;
  installEvent.prompt();
  const choice = await installEvent.userChoice;
  installEvent = null;
  return choice && choice.outcome === 'accepted';
}

// 이 창에서만 쓰는 표시(sessionStorage). 키 이름 앞에 easy-glass를 붙인다.
export const SESSION_KEYS = { stayInApp: 'easy-glass:stayInApp' };
