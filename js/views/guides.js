// 앱 안 브라우저(당근 채팅 등)에서 기본 브라우저로 여는 안내, 홈 화면 추가 안내
import { h, mount, go, toast } from '../ui.js';
import { isIOS, isAndroid, isSamsungBrowser, isStandalone, inApp, appBaseUrl, canPromptInstall, promptInstall, SESSION_KEYS } from '../platform.js';
import { copyText } from '../feedback.js';

// 기록을 시작하기 전에 한 번 띄운다. '그래도 여기서 계속 쓰기'를 누르면 이 창에서는 다시 띄우지 않는다.
export function needInAppGuide() {
  return inApp().inapp && !sessionStorage.getItem(SESSION_KEYS.stayInApp);
}

export function inAppView(next = '#/') {
  const ia = inApp();
  const where = ia.app === 'daangn' ? '당근 앱' : '앱';
  const url = appBaseUrl();
  const copyBtn = h('button', {
    type: 'button', class: 'btn btn-primary btn-xl', id: 'copy-link',
    onclick: async () => toast(await copyText(url) ? '주소를 복사했어요. 기본 브라우저 주소창에 붙여 넣어 주세요.' : '복사하지 못했어요. 아래 주소를 길게 눌러 복사해 주세요.'),
  }, '주소 복사하기');

  const ios = h('section', { class: 'guide', id: 'guide-ios' },
    h('h2', {}, '아이폰이라면'),
    h('ol', { class: 'steps' },
      h('li', {}, '화면 위나 아래의 ', h('b', {}, '⋯ 또는 공유 버튼'), '을 눌러 ', h('b', {}, 'Safari로 열기'), '가 있으면 누르세요.'),
      h('li', {}, '없으면 ', h('b', {}, '주소 복사하기'), '를 누르고, 사파리를 열어 주소창에 붙여 넣으세요.'),
    ),
  );
  const android = h('section', { class: 'guide', id: 'guide-android' },
    h('h2', {}, '갤럭시라면'),
    h('ol', { class: 'steps' },
      h('li', {}, '화면 위나 아래의 ', h('b', {}, '점 세 개(⋮)'), '를 눌러 ', h('b', {}, '다른 브라우저로 열기'), '가 있으면 누르세요.'),
      h('li', {}, '없으면 ', h('b', {}, '주소 복사하기'), '를 누르고, 크롬이나 삼성 인터넷을 열어 주소창에 붙여 넣으세요.'),
    ),
  );

  mount(h('main', { class: 'page', id: 'inapp-guide' },
    h('h1', {}, '기본 브라우저로 열어 주세요'),
    h('p', { class: 'lead' }, `지금은 ${where} 안의 브라우저로 열려 있어요. 여기서 쓴 기록은 나중에 보이지 않거나 지워질 수 있어요.`),
    copyBtn,
    h('p', { class: 'muted small url-text' }, url),
    isIOS ? [ios, android] : [android, ios],
    h('p', { class: 'muted' }, '기본 브라우저에서 연 뒤 홈 화면에 추가해 두면 다음부터 아이콘으로 바로 열 수 있어요.'),
    h('button', {
      type: 'button', class: 'btn btn-ghost', id: 'stay-inapp',
      onclick: () => { sessionStorage.setItem(SESSION_KEYS.stayInApp, '1'); go(next); },
    }, '그래도 여기서 계속 쓰기'),
  ));
}

function iosSteps() {
  return h('section', { class: 'guide' },
    h('h2', {}, '아이폰'),
    h('img', { class: 'guide-img', src: './img/guide/home-ios.svg', alt: '공유 버튼(크롬은 주소창 오른쪽, 사파리는 화면 아래)을 누르고, 홈 화면에 추가를 누른 뒤, 오른쪽 위 추가를 누릅니다.' }),
    h('ol', { class: 'steps' },
      h('li', {}, h('b', {}, '공유 버튼(네모에 위쪽 화살표)'), '을 누르세요. 사파리는 화면 아래, 크롬은 주소창 오른쪽에 있어요. 다른 브라우저는 공유 메뉴를 여세요.'),
      h('li', {}, '목록을 올려 ', h('b', {}, '홈 화면에 추가'), '를 누르세요.'),
      h('li', {}, '오른쪽 위 ', h('b', {}, '추가'), '를 누르세요.'),
      h('li', {}, '이제부터는 ', h('b', {}, '홈 화면의 와인 한 잔 아이콘'), '으로 여세요.'),
    ),
  );
}

function androidSteps() {
  return h('section', { class: 'guide' },
    h('h2', {}, '갤럭시 (크롬 또는 삼성 인터넷)'),
    h('img', { class: 'guide-img', src: './img/guide/home-android.svg', alt: '오른쪽 위 점 세 개를 누르고 홈 화면에 추가를 누른 뒤 추가를 누릅니다.' }),
    h('ol', { class: 'steps' },
      h('li', {}, h('b', {}, '크롬'), ': 오른쪽 위 ', h('b', {}, '점 세 개(⋮)'), ' → ', h('b', {}, '홈 화면에 추가'), ' → ', h('b', {}, '추가')),
      h('li', {}, h('b', {}, '삼성 인터넷'), ': 아래 ', h('b', {}, '줄 세 개(≡)'), ' → ', h('b', {}, '현재 페이지 추가'), ' → ', h('b', {}, '홈 화면')),
      h('li', {}, '이제부터는 ', h('b', {}, '홈 화면의 와인 한 잔 아이콘'), '으로 여세요.'),
    ),
  );
}

// 다른 화면 안에 넣는 짧은 안내
export function homeGuideCard() {
  if (isStandalone()) return null;
  return h('a', { class: 'notice', href: '#/home-guide/reminder' },
    h('strong', {}, '홈 화면에 추가하셨나요?'),
    h('span', {}, ' 아이콘으로 열면 기록이 더 안전하게 남아요. 방법 보기 ›'));
}

export function homeGuideView() {
  const installBtn = canPromptInstall() ? h('button', {
    type: 'button', class: 'btn btn-primary btn-xl',
    onclick: async () => { if (await promptInstall()) go('#/'); },
  }, '홈 화면에 바로 추가하기') : null;

  let guides;
  if (isIOS) guides = [iosSteps()];
  else if (isAndroid || isSamsungBrowser) guides = [androidSteps()];
  else guides = [iosSteps(), androidSteps()];

  mount(h('main', { class: 'page' },
    h('h1', {}, isStandalone() ? '홈 화면에서 잘 열렸어요' : '홈 화면에 추가해 두면 편해요'),
    isStandalone() ? h('p', { class: 'lead' }, '앞으로도 이 아이콘으로 열어 주세요.') : [
      h('p', { class: 'lead' }, '홈 화면에 아이콘을 만들어 두면 앱처럼 바로 열리고, 기록이 더 안전하게 남아요.'),
      isIOS ? h('p', { class: 'notice', id: 'ios-storage-note' }, h('strong', {}, '아이폰은 사파리와 홈 화면 아이콘의 저장 공간이 따로예요. '), '사파리에서 쓴 기록은 아이콘으로 열면 보이지 않아요. 아이콘을 만든 뒤에는 아이콘으로만 열어 주세요. 이미 쓴 기록은 설정 → 기록 내보내기로 옮길 수 있어요.') : null,
      installBtn,
      guides,
      h('p', { class: 'muted' }, '홈 화면 아이콘으로 처음 열면 별칭을 한 번 더 적어 주세요.'),
    ],
    h('div', { class: 'bottom-actions' },
      h('a', { class: 'btn btn-ghost btn-xl', href: '#/' }, '처음 화면으로'),
    ),
  ));
}
