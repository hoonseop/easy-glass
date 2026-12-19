// 의견 보내기 글. 버전과 휴대폰·브라우저 종류만 넣고, 별칭이나 기록 내용은 넣지 않는다.
import { phoneLabel, browserLabel, isStandalone } from './platform.js';

export function feedbackText(version) {
  return [
    '[와인 한 잔 의견]',
    `버전: ${version || '알 수 없음'}`,
    `휴대폰: ${phoneLabel()}`,
    `브라우저: ${browserLabel()}`,
    `홈 화면 앱으로 열었나요: ${isStandalone() ? '예' : '아니요'}`,
    '불편했던 점: ',
  ].join('\n');
}

// 글 복사하기 (복사 기능이 막힌 브라우저를 위한 예전 방식도 함께 시도)
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* 아래 방식으로 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}
