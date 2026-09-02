# 다앎쥐 🐿️

> 당신의 데스크톱에 사는 픽셀아트 AI 친구.  
> 과거 Microsoft Office의 Rocky처럼 화면 구석에 떠 있으며, 노란 말풍선으로 대화해요.

![다앎쥐](assets/docomon.png)

## 소개

다앎쥐는 화면 우측 하단에 항상 떠 있는 픽셀아트 다람쥐 마스코트예요. 클릭하면 인라인 채팅창이 활성화되고, 질문하면 노란 말풍선으로 친근하게 답해줘요. 주식, 코인, 뉴스, 건강, 법률, 운동, 게임 등 7가지 전문 에이전트로 전환하면, 각 분야에 맞는 캐릭터로 바뀌고 전용 도구를 사용해요.

## 특징

- **Rocky 스타일 인터페이스** — 마스코트 자체에서 직접 대화 (별도 채팅창 없음)
- **노란 말풍선** — 다앎쥐가 답변을 말풍선으로 표시, 클릭하면 사라져요
- **7개 전문 에이전트** — 각 에이전트마다 고유 캐릭터 이미지 + 전용 도구
- **실시간 도구** — 코인 시세, 주식 시세, 뉴스 검색, 웹 검색 등 (필요할 때만 자동 실행)
- **한국어/영어 지원** — 질문 언어에 맞춰 답변
- **Z.ai GLM API** — glm-4.7~5.2 스트리밍 채팅
- **API 키 암호화 저장** — AES-256-GCM + 머신 바인딩
- **다앎쥐만의 친구 말투** — 해요체 존댓말, 간결하고 다정하게

## 에이전트

| 에이전트 | 설명 | 도구 |
|---------|------|------|
| 일반 | 다정한 대화 친구 | 없음 |
| 투자 | 주식/코인/부동산 시세 분석 | 웹검색, 코인시세, 주식시세, 뉴스 |
| 뉴스/시사 | 최신 뉴스 요약 및 시사 분석 | 웹검색, 뉴스, 해커뉴스 |
| 건강 | 증상 분석 및 건강 정보 | 웹검색, 위키, 논문 |
| 법률 | 법률 개념 설명 및 조치 안내 | 웹검색, 위키 |
| 운동 | 스포츠 소식 및 운동 방법 | 웹검색, 뉴스, 레딧 |
| 게임 | 게임 공략 및 꿀팁 | 웹검색, 뉴스, 위키, 레딧 |

## 시작하기

### 요구사항

- Node.js 18+
- Windows (macOS/Linux도 대부분 작동)

### 설치

```bash
git clone https://github.com/jettiy/다앎쥐.git
cd 다앎쥐
npm install
```

### 설정

1. 설정 파일 복사:
```bash
cp config.example.json config.json
```

2. `config.json`에 Z.ai API 키 입력 (설정 패널에서도 가능):
```json
{
  "apiKey": "your-zai-api-key",
  "baseURL": "https://api.z.ai/api/coding/paas/v4",
  "modelName": "glm-4.7"
}
```

API 키는 [Z.ai](https://z.ai)에서 발급받을 수 있어요.

### 실행

```bash
npm start
```

다앎쥐가 화면 우측 하단에 나타나요. 클릭해서 대화를 시작하세요!

### 빌드 (인스톨러)

```bash
npm run build
```

`dist/` 폴더에 `다앎쥐-Setup.exe`가 생성돼요.

## 사용법

1. **다앎쥐 클릭** → 채팅 입력창에 포커스
2. **질문 입력 + Enter** → 노란 말풍선으로 답변
3. **말풍선 클릭** → 닫기
4. **📜 기록 버튼** → 대화 기록 보기
5. **⚙️ 설정 버튼** → 에이전트 전환, API 키 설정, 언어 변경
6. **에이전트 전환** → 다앎쥐 캐릭터가 해당 분야 이미지로 바뀜

## 기술 스택

- **Electron 42** — 데스크톱 앱 프레임워크
- **투명 보더리스 창** — 항상 위에 떠 있는 마스코트
- **Z.ai GLM API** — 스트리밍 채팅 (SSE)
- **AES-256-GCM + PBKDF2** — API 키 암호화 (머신 바인딩)
- **무료 공개 API** — DuckDuckGo, CoinGecko, Google News, Wikipedia, Reddit, arXiv, Hacker News

## 프로젝트 구조

```
다앎쥐/
├── desktop-pet.html       # 마스코트 창 (말풍선 + 채팅 + 캐릭터)
├── pet-chat-bubble.html    # 설정 패널 (5탭)
├── preload.js              # IPC 브릿지
├── main.js                 # 메인 프로세스
├── config.example.json     # 설정 템플릿
├── assets/
│   ├── agents/             # 7개 에이전트 캐릭터 PNG
│   ├── docomon.png         # 기본 다앎쥐
│   └── app-icon.ico        # 앱 아이콘
├── src/
│   ├── main/               # 메인 프로세스 모듈
│   │   ├── window-manager.js
│   │   ├── tool-handlers.js
│   │   ├── crypto-utils.js
│   │   └── tray-manager.js
│   ├── renderer/           # 렌더러 프로세스
│   │   ├── chat.js         # 공유 채팅 엔진
│   │   ├── mascot-chat.js  # 마스코트 인라인 채팅
│   │   ├── panel-ui.js     # 설정 패널 UI
│   │   ├── tools.js        # 도구 디스패처
│   │   └── model-adapter.js
│   └── data/
│       └── agents.json     # 7개 에이전트 정의
└── package.json
```

## 크레딧

이 프로젝트는 [Live2DPet](https://github.com/x380kkm/Live2DPet) (MIT)를 기반으로 포크하여 제작했어요. 투명 창, 드래그, 마스코트 시스템의 기반을 제공받았습니다.

## 라이선스

MIT License — 자유롭게 사용, 수정, 배포할 수 있어요.
