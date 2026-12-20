# 편안하게 와인 한 잔

동네 와인모임에서 마신 와인을 가볍게 남기는 휴대폰 기록장입니다. 별점 하나만 남겨도 되고, 모든 항목은 선택입니다.

- 앱 주소: **https://hoonseop.github.io/easy-glass/**
- 서버, 로그인, 광고, 추적이 없습니다. 기록은 각자 휴대폰 안에만 있고, 외부로 나가는 요청은 0건입니다.
- 순수 HTML·CSS·JavaScript 정적 웹앱입니다(빌드 도구 없음). QR 라이브러리는 `vendor/`에 들어 있습니다.
- hoonseop/tasting-note v0.2.3(a8f5117)을 바탕으로 만들었습니다. 차이는 [docs/requirements.md](docs/requirements.md) 3절에 있습니다.

## GitHub Pages 켜기

1. 저장소 **Settings → Pages**로 갑니다.
2. **Build and deployment → Source**에서 **Deploy from a branch**를 고릅니다.
3. **Branch**를 `main`, 폴더를 `/ (root)`로 고르고 **Save**를 누릅니다.
4. 1~2분 뒤 https://hoonseop.github.io/easy-glass/ 가 열리면 됩니다.

![Settings → Pages → Deploy from a branch → main, / (root) → Save](docs/img/pages-settings.svg)

## 문서

- [docs/requirements.md](docs/requirements.md): 요구 사항 정본, 결정, tasting-note와의 차이, 진행 기록과 남은 일
- [docs/attendee-guide.html](docs/attendee-guide.html): 참석자용 안내(A4 한 장)
- [docs/host-guide.html](docs/host-guide.html): 주최자용 안내(첫 쪽: 당일 진행 요약)
- [docs/device-checklist.md](docs/device-checklist.md): 실기기 확인 목록(아이폰·갤럭시, 당근 채팅 링크, 공개 QR, 결과 카드, 사진)
- [docs/screenshots/](docs/screenshots/): 화면 사진(지어낸 모임·와인·라벨·병 그림). `SHOTS=1 npm test`로 다시 만듭니다.

## 개발

```bash
npm install
```

```bash
npm test
```

```bash
npm run serve
```

- `npm test`: `tests/run.cjs`를 Playwright로 돌립니다. 내 크롬으로 돌리려면 `CHROME_PATH=크롬 경로`, 일부만 돌리려면 `ONLY=정규식`을 붙입니다.
- `npm run serve`: http://localhost:8080/easy-glass/ 로 띄웁니다(Pages와 같은 하위 경로).
- 현재 버전 0.3.0. 앱 파일을 바꾸면 `sw.js`의 `VERSION`을 올립니다(서비스 워커 캐시 이름이 함께 바뀝니다).
- 앱 안 브라우저(당근 앱 등) 알아보기 규칙은 `js/inapp-rules.js` 한 곳에 있습니다.
- `tools/`: 아이콘(`make-icons.mjs`), 안내 그림(`make-guide-svgs.mjs`), 접속 QR(`make-qr.mjs`) 만들기.
