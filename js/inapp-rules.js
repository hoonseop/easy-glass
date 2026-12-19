// 앱 안 브라우저(웹뷰) 알아보기 규칙. ▶ 규칙을 고칠 때는 이 파일만 고친다.
// 당근 앱의 웹뷰 사용자 에이전트(UA)는 공개된 자료가 없어 아래 '당근 후보'는 아직 확인되지 않았다.
// 실기기에서 설정 → '이 휴대폰 환경 보기'로 실제 UA를 복사해 DAANGN에 맞는 글자를 넣으면 된다.
// (docs/device-checklist.md 참고)

// 당근 앱으로 볼 글자(확인 전 후보). 안드로이드 패키지 이름은 com.towneers.www 이다.
export const DAANGN = [/daangn/i, /karrot/i, /towneers/i];

// 이름이 알려진 다른 앱 안 브라우저
export const KNOWN_INAPP = [/KAKAOTALK/i, /NAVER\(inapp/i, /\bLine\//i, /Instagram/i, /FBAN|FBAV|FB_IAB/i, /DaumApps/i, /everytimeApp/i, /BAND\//i];

// 휴대폰에 따로 설치하는 일반 브라우저(앱 안 브라우저가 아님)
const IOS_BROWSERS = /CriOS|FxiOS|EdgiOS|OPiOS|Whale|YaBrowser|DuckDuckGo|NAVER\(iPhone/i;

// ua: 사용자 에이전트, standalone: 홈 화면 아이콘으로 열었는지
// 돌려주는 값: { inapp: true/false, app: 'daangn' | 'other' | '', reason: 알아본 까닭(설정 화면에 보여 준다) }
export function detectInApp(ua, { standalone = false } = {}) {
  ua = String(ua || '');
  if (standalone) return { inapp: false, app: '', reason: '홈 화면 아이콘' };
  if (DAANGN.some((re) => re.test(ua))) return { inapp: true, app: 'daangn', reason: '당근 표시' };
  if (KNOWN_INAPP.some((re) => re.test(ua))) return { inapp: true, app: 'other', reason: '알려진 앱 표시' };
  // 안드로이드 웹뷰는 UA에 '; wv)'가 들어간다
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return { inapp: true, app: 'other', reason: '안드로이드 웹뷰 표시(wv)' };
  // 아이폰 웹뷰는 사파리·다른 브라우저와 달리 UA 끝에 'Safari/'가 없다
  if (/iPhone|iPad|iPod/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !IOS_BROWSERS.test(ua)) {
    return { inapp: true, app: 'other', reason: '아이폰 웹뷰 표시(Safari 없음)' };
  }
  return { inapp: false, app: '', reason: '일반 브라우저' };
}
