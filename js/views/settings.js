// 설정, 기록 내보내기, 되살리기, 이 휴대폰 환경 보기
import { h, mount, topbar, choiceGroup, toast, go } from '../ui.js';
import * as settings from '../settings.js';
import { notes } from '../db.js';
import { getVersion, checkForUpdate } from '../update.js';
import { shareButtons } from '../share.js';
import { buildBackupBlob, backupFilename, markBackedUp, restoreFromText, unsavedCount, estimateBackup, sizeLabel } from '../backup.js';
import { isStandalone, inApp, userAgent } from '../platform.js';
import { feedbackText, copyText } from '../feedback.js';

export async function settingsView() {
  const sizes = [{ id: 'normal', label: '보통' }, { id: 'large', label: '크게' }, { id: 'xlarge', label: '아주 크게' }];
  const nick = h('input', { class: 'input', type: 'text', id: 'nick', maxlength: '12', value: settings.get('nickname') });
  const toggle = h('input', { type: 'checkbox', id: 'share-nick', class: 'switch', checked: settings.get('shareNickname') });
  toggle.addEventListener('change', () => settings.set('shareNickname', toggle.checked));
  const version = h('span', {}, '확인 중…');
  // 의견 보내기: 별칭이나 기록 내용은 넣지 않는다
  const fbPreview = h('pre', { class: 'feedback-preview', 'aria-label': '보낼 글' }, feedbackText(null));
  const fbCopy = h('button', { type: 'button', class: 'btn btn-secondary', hidden: true, onclick: async () => {
    toast(await copyText(fbPreview.textContent) ? '글을 복사했어요. 채팅창에 붙여 넣어 주세요.' : '복사하지 못했어요. 위 글을 길게 눌러 복사해 주세요.');
  } }, '글 복사하기');
  const canShare = typeof navigator.share === 'function';
  const fbSend = h('button', { type: 'button', class: 'btn btn-primary', hidden: !canShare, onclick: async () => {
    try {
      await navigator.share({ text: fbPreview.textContent });
    } catch (e) {
      if (e && e.name === 'AbortError') return; // 사용자가 닫음
      fbSend.hidden = true; fbCopy.hidden = false;
    }
  } }, '의견 보내기');
  fbCopy.hidden = canShare; // 공유 창을 열 수 없으면 처음부터 복사 버튼
  getVersion().then((v) => { version.textContent = v || '알 수 없음'; fbPreview.textContent = feedbackText(v); });
  const count = await notes.count();
  const unsaved = await unsavedCount();
  const last = settings.get('lastBackupAt');

  mount(topbar('설정', '#/'), h('main', { class: 'page' },
    h('h1', {}, '설정'),

    h('section', { class: 'set-block' },
      h('h2', {}, '글자 크기'),
      choiceGroup(sizes, settings.get('fontSize'), (v) => settings.set('fontSize', v), { label: '글자 크기' }),
    ),

    h('section', { class: 'set-block' },
      h('h2', {}, '기록 내보내기와 되살리기'),
      h('p', {}, `기록 ${count}개` + (last ? ` · 마지막으로 내보낸 날 ${new Date(last).toLocaleDateString('ko-KR')}` : ' · 아직 내보낸 적 없음')),
      unsaved ? h('p', { class: 'notice notice-warn' }, `내보내지 않은 기록이 ${unsaved}개 있어요.`) : null,
      h('a', { class: 'btn btn-primary', href: '#/backup' }, '기록 전체를 파일로 내보내기'),
      h('a', { class: 'btn btn-secondary', href: '#/restore' }, '파일에서 기록 되살리기'),
      !isStandalone() ? h('a', { class: 'btn btn-secondary', href: '#/home-guide' }, '홈 화면에 추가하는 방법') : null,
    ),

    h('section', { class: 'set-block' },
      h('h2', {}, '별칭'),
      h('label', { class: 'field-label', for: 'nick' }, '별칭(실명 대신)'),
      h('div', { class: 'inline-form' }, nick, h('button', {
        type: 'button', class: 'btn btn-secondary',
        onclick: async () => { const v = nick.value.trim(); if (!v) return; await settings.set('nickname', v); toast('별칭을 바꿨어요.'); },
      }, '바꾸기')),
      h('label', { class: 'switch-row', for: 'share-nick' }, toggle, h('span', {}, '보관용 사진에 별칭 넣기')),
    ),

    h('section', { class: 'set-block' },
      h('h2', {}, '의견 보내기'),
      h('p', {}, '불편했던 점을 주최자에게 알려 주세요. 아래 글이 채워진 채로 공유 창이 열려요. 받는 사람을 고르고, "불편했던 점:" 뒤에 적어 보내 주세요.'),
      fbPreview,
      fbSend, fbCopy,
      h('p', { class: 'muted small' }, '별칭이나 기록 내용은 들어가지 않아요.'),
    ),

    h('section', { class: 'set-block' },
      h('h2', {}, '개인정보'),
      h('p', {}, '이 앱은 어떤 정보도 모으지 않아요. 기록과 별칭은 이 휴대폰 안에만 저장돼요.'),
      h('p', { class: 'muted' }, '이 사이트를 열면 호스팅 업체(GitHub)가 보안 목적으로 접속 IP를 기록합니다. 앱 자체는 어떤 정보도 수집하지 않습니다.'),
    ),

    h('details', { class: 'set-block more' },
      h('summary', {}, '그 밖의 기능'),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { checkForUpdate(); toast('새 버전을 확인하고 있어요.'); } }, '새 버전 확인하기'),
      envBlock(),
    ),

    h('p', { class: 'version muted' }, '버전 ', version, ' · ', h('span', { class: 'beta-tag inline' }, '시험판')),
  ));
}

// 이 휴대폰 환경 보기: 앱 안 브라우저 알아보기 규칙을 실기기에서 맞추기 위한 정보(어디로도 보내지 않음)
function envBlock() {
  const ia = inApp();
  const info = [
    `앱 안 브라우저: ${ia.inapp ? (ia.app === 'daangn' ? '예 (당근)' : '예') : '아니요'} · ${ia.reason}`,
    `홈 화면 아이콘으로 열었나요: ${isStandalone() ? '예' : '아니요'}`,
    `사용자 에이전트: ${userAgent}`,
  ].join('\n');
  return h('div', { id: 'env-info' },
    h('h3', {}, '이 휴대폰 환경 보기'),
    h('p', { class: 'muted small' }, '앱 안 브라우저 안내가 잘 맞는지 확인할 때 써요. 이 글은 어디로도 보내지 않아요.'),
    h('pre', { class: 'feedback-preview', id: 'env-text' }, info),
    h('button', { type: 'button', class: 'btn btn-secondary', onclick: async () => toast(await copyText(info) ? '복사했어요.' : '복사하지 못했어요. 글을 길게 눌러 복사해 주세요.') }, '환경 정보 복사하기'),
  );
}

export async function backupView() {
  const count = await notes.count();
  const est = count ? await estimateBackup() : null;
  const noPhotoHolder = h('div', { id: 'backup-nophoto' });
  mount(topbar('기록 내보내기', '#/settings'), h('main', { class: 'page' },
    h('h1', {}, '기록 전체를 파일로 내보내기'),
    count === 0 ? h('p', { class: 'empty' }, '아직 내보낼 기록이 없어요.') : [
      h('p', { class: 'lead' }, `기록 ${count}개와 받은 모임${est.photoCount ? `, 사진 ${est.photoCount}장` : ''}을 파일 하나로 만들어요.`),
      h('p', { class: 'notice', id: 'backup-size' }, `예상 파일 크기: 약 ${sizeLabel(est.withPhotos)}`, est.photoCount ? ` (사진을 빼면 약 ${sizeLabel(est.withoutPhotos)})` : ''),
      h('p', {}, '휴대폰을 바꾸거나, 사파리에서 홈 화면 아이콘으로 옮길 때 이 파일로 되살릴 수 있어요.'),
      shareButtons(buildBackupBlob({ withPhotos: true }), backupFilename(), {
        sendLabel: '파일 공유하기',
        hint: '공유 창에서 메모, 드라이브, 나에게 보내기 등 잘 보관되는 곳을 골라 주세요.',
        onDone: async () => { await markBackedUp(); toast('내보냈어요.'); },
      }),
      est.photoCount ? h('section', { class: 'set-block' },
        h('h2', {}, '사진 빼고 내보내기'),
        h('p', { class: 'muted small' }, '파일이 너무 커서 보내기 어려우면 사진을 빼고 기록만 내보낼 수 있어요. 이 파일로 되살리면 사진은 들어오지 않아요.'),
        h('button', {
          type: 'button', class: 'btn btn-secondary', id: 'backup-nophoto-btn',
          onclick: (e) => {
            e.currentTarget.remove();
            noPhotoHolder.replaceChildren(shareButtons(buildBackupBlob({ withPhotos: false }), backupFilename().replace('.txt', '-nophoto.txt'), {
              sendLabel: '사진 뺀 파일 공유하기', saveLabel: '사진 뺀 파일 저장하기',
              onDone: async () => { await markBackedUp(); toast('내보냈어요.'); },
            }));
          },
        }, '사진 빼고 내보내기'),
        noPhotoHolder) : null,
      h('p', { class: 'muted' }, '이 파일은 나중에 기록을 되살릴 때 써요. 지우지 말고 두세요.'),
    ],
  ));
}

export function restoreView() {
  const input = h('input', { type: 'file', id: 'restore-file', accept: '.txt,.json,text/plain,application/json', class: 'file-input' });
  const result = h('div', { role: 'status' });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    try {
      const text = await f.text();
      const r = await restoreFromText(text);
      if (!settings.get('welcomeDone') && settings.get('nickname')) await settings.set('welcomeDone', true);
      result.replaceChildren(
        h('p', { class: 'notice', id: 'restore-result' }, h('strong', {}, '되살렸어요. '), `새로 들어온 기록 ${r.added}개, 바뀐 기록 ${r.updated}개, 이미 있던 기록 ${r.same}개${r.photos ? `, 사진 ${r.photos}장` : ''}.`),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => go(settings.get('welcomeDone') ? '#/notes' : '#/welcome') }, '기록 보러 가기'),
      );
    } catch (e) {
      result.replaceChildren(h('p', { class: 'error' }, e.message));
    }
    input.value = '';
  });

  mount(topbar('기록 되살리기', settings.get('welcomeDone') ? '#/settings' : '#/welcome'), h('main', { class: 'page' },
    h('h1', {}, '파일에서 기록 되살리기'),
    h('p', { class: 'lead' }, '예전에 "기록 전체를 파일로 내보내기"로 만든 파일(easy-glass-backup-날짜.txt)을 골라 주세요.'),
    h('label', { class: 'btn btn-primary btn-xl', for: 'restore-file' }, '파일 고르기'),
    input,
    result,
    h('p', { class: 'muted' }, '지금 휴대폰에 있는 기록은 지워지지 않아요. 같은 기록은 더 최근 것으로 남겨요.'),
  ));
}
