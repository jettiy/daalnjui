/**
 * tools.js — 다앎쥐 에이전트 도구 디스패처
 *
 * 핵심 원칙:
 * 1. 도구는 "필요할 때만" 실행 — 키워드 감지 기반 (사용자가 물어볼 때만)
 * 2. 병렬 실행 — Promise.all로 동시 처리 (순차 대기 제거)
 * 3. 일상 대화(인사/날씨 등)는 도구 없이 즉시 응답
 *
 * 메인 프로세스 IPC로 외부 API 호출 (CORS 우회).
 */

const Tools = {
    // ============================================================
    // 개별 도구 래퍼 (IPC 호출)
    // ============================================================
    async webSearch(query, maxResults = 5) {
        try {
            const r = await window.electronAPI.toolCall('web-search', { query, maxResults });
            return r.success ? r.data : [];
        } catch (e) { console.warn('[Tools] webSearch:', e.message); return []; }
    },

    async cryptoPrice(coinId = 'bitcoin') {
        try {
            const r = await window.electronAPI.toolCall('crypto-price', { coinId });
            return r.success ? r.data : null;
        } catch (e) { console.warn('[Tools] cryptoPrice:', e.message); return null; }
    },

    async stockPrice(symbol, apiKey) {
        if (!apiKey) return null;
        try {
            const r = await window.electronAPI.toolCall('stock-price', { symbol, apiKey });
            return r.success ? r.data : null;
        } catch (e) { console.warn('[Tools] stockPrice:', e.message); return null; }
    },

    async newsSearch(query, apiKey, lang = 'ko') {
        if (!apiKey) return [];
        try {
            const r = await window.electronAPI.toolCall('news-search', { query, apiKey, lang });
            return r.success ? r.data : [];
        } catch (e) { console.warn('[Tools] newsSearch:', e.message); return []; }
    },

    async _callTool(name, params) {
        try {
            const r = await window.electronAPI.toolCall(name, params);
            return r.success ? r.data : null;
        } catch (e) { console.warn('[Tools] ' + name + ':', e.message); return null; }
    },

    // ============================================================
    // 메인 디스패처 — 필요할 때만, 병렬로
    // ============================================================
    async runTools(tools, userMessage, agentApiKeys) {
        if (!tools || tools.length === 0) return [];

        const msg = (userMessage || '').toLowerCase();
        const lang = 'ko';

        // 일상 대화 감지 — 도구가 전혀 필요 없는 경우 조기 종료
        if (this._isCasualChat(userMessage)) {
            return [];
        }

        // 도구 실행 여부를 먼저 결정한 뒤, 결정된 도구들만 병렬 실행.
        const tasks = [];

        // 웹 검색 — 검색이 필요한 질문일 때만
        if (tools.includes('web-search') && this._needsSearch(userMessage)) {
            tasks.push(
                this.webSearch(this._extractKeyword(userMessage), 3)
                    .then(d => d && d.length > 0 ? { tool: 'web-search', query: this._extractKeyword(userMessage), data: d } : null)
            );
        }

        // Google News — 뉴스/최신/이슈 키워드 감지 시
        if (tools.includes('google-news') && this._needsNews(userMessage)) {
            tasks.push(
                this._callTool('google-news', { query: this._extractKeyword(userMessage), lang })
                    .then(d => d && d.length > 0 ? { tool: 'google-news', data: d.slice(0, 4) } : null)
            );
        }

        // 코인 시세 — 코인 키워드 감지 시
        if (tools.includes('crypto-price')) {
            const coin = this._detectCoin(msg);
            if (coin) {
                tasks.push(
                    this.cryptoPrice(coin)
                        .then(d => d ? { tool: 'crypto-price', coin, data: d } : null)
                );
            }
        }

        // 한국 주식 — 종목 감지 시
        if (tools.includes('naver-stock')) {
            const sym = this._detectKoreanStock(msg);
            if (sym) {
                tasks.push(
                    this._callTool('naver-stock', { symbol: sym })
                        .then(d => d ? { tool: 'naver-stock', symbol: sym, data: d } : null)
                );
            }
        }

        // 해외 주식 — 종목 감지 시
        if (tools.includes('stock-price')) {
            const sym = this._detectStockSymbol(msg);
            if (sym) {
                tasks.push(
                    this.stockPrice(sym, agentApiKeys?.alphavantage)
                        .then(d => d ? { tool: 'stock-price', symbol: sym, data: d } : null)
                );
            }
        }

        // Wikipedia — 지식 조회 질문 감지 시
        if (tools.includes('wikipedia') && this._needsKnowledge(userMessage)) {
            tasks.push(
                this._callTool('wikipedia', { query: this._extractKeyword(userMessage), lang })
                    .then(d => d ? { tool: 'wikipedia', data: d } : null)
            );
        }

        // Reddit — 서브레딧 감지 시
        if (tools.includes('reddit')) {
            const sub = this._detectSubreddit(msg);
            if (sub) {
                tasks.push(
                    this._callTool('reddit', { subreddit: sub })
                        .then(d => d && d.length > 0 ? { tool: 'reddit', subreddit: sub, data: d.slice(0, 3) } : null)
                );
            }
        }

        // Hacker News — 기술 관련 질문 시
        if (tools.includes('hacker-news') && this._needsTechNews(userMessage)) {
            tasks.push(
                this._callTool('hacker-news', { query: this._extractKeyword(userMessage) })
                    .then(d => d && d.length > 0 ? { tool: 'hacker-news', data: d.slice(0, 3) } : null)
            );
        }

        // arXiv — 학술 질문 시
        if (tools.includes('arxiv') && this._isAcademicQuery(msg)) {
            tasks.push(
                this._callTool('arxiv', { query: this._extractKeyword(userMessage) })
                    .then(d => d && d.length > 0 ? { tool: 'arxiv', data: d.slice(0, 2) } : null)
            );
        }

        // Jina Reader — URL 감지 시
        if (tools.includes('jina-reader')) {
            const url = this._detectUrl(userMessage);
            if (url) {
                tasks.push(
                    this._callTool('jina-reader', { url })
                        .then(d => d ? { tool: 'jina-reader', url, data: d } : null)
                );
            }
        }

        // SearXNG — 검색이 필요한데 다른 도구 결과가 충분치 않을 때 (폴백)
        // 병렬 실행 후 결과가 부족하면 추가 실행
        if (tasks.length === 0 && tools.includes('searxng') && this._needsSearch(userMessage)) {
            tasks.push(
                this._callTool('searxng', { query: this._extractKeyword(userMessage) })
                    .then(d => d && d.length > 0 ? { tool: 'searxng', data: d } : null)
            );
        }

        // 등록된 도구가 없으면 빈 배열 (LLM 즉시 호출)
        if (tasks.length === 0) return [];

        // 병렬 실행 — 모든 도구 동시에 (순차 대기 제거)
        const settled = await Promise.all(tasks.map(p => p.catch(e => {
            console.warn('[Tools] 병렬 실행 실패:', e.message);
            return null;
        })));

        // null 제거
        return settled.filter(r => r !== null);
    },

    // ============================================================
    // 의도 감지 — 도구 실행 여부 결정
    // ============================================================

    // 일상 대화 (도구 불필요)
    _isCasualChat(msg) {
        const casual = [
            '안녕', '안녕하세요', 'hi', 'hello', 'hey', '방가', '반가워',
            '고마워', '감사', 'thanks', 'thank you',
            '잘가', '안녕히', 'bye', 'goodbye',
            '너 누구', '너 뭐야', '누구세요', '이름이 뭐', 'who are you',
            '뭐해', '뭐하고 있어', '심심해', 'ㅋㅋ', 'ㅎㅎ', '좋아', '응'
        ];
        const lower = msg.toLowerCase().trim();
        // 전체 메시지가 인사/감정 표현에 가까울 때만 true
        if (lower.length < 15) {
            return casual.some(c => lower.includes(c));
        }
        return false;
    },

    // 검색 필요 여부
    _needsSearch(msg) {
        const searchHints = [
            '검색', '찾아', '찾아줘', '알아봐', 'lookup', 'search',
            '최신', '요즘', '지금', '오늘', '이번', '최근', '현재',
            '누구야', '뭐야', '무엇', '어떤', '알려줘', '설명',
            '뉴스', '이슈', '사건', '사고'
        ];
        const lower = msg.toLowerCase();
        return searchHints.some(h => lower.includes(h));
    },

    // 뉴스 필요 여부
    _needsNews(msg) {
        const newsHints = [
            '뉴스', '뉴스찾아', '기사', '이슈', '사건', '사고',
            '최신', '오늘의', '이번 주', '이번 달', '요즘',
            '정치', '경제', '사회', '국제', '속보', '보도',
            'news', 'latest', 'today', 'recent'
        ];
        const lower = msg.toLowerCase();
        return newsHints.some(h => lower.includes(h));
    },

    // 지식 조회 필요 여부 (Wikipedia 대상)
    _needsKnowledge(msg) {
        const knowledgeHints = [
            '누구야', '뭐야', '무엇인', '설명해', '알려줘',
            '누가', '언제', '어디서', '어떻게', '왜',
            '정의', '의미', '뜻', '종류', '역사',
            'who', 'what', 'when', 'where', 'why', 'how'
        ];
        const lower = msg.toLowerCase();
        return knowledgeHints.some(h => lower.includes(h));
    },

    // 기술 뉴스 필요 여부
    _needsTechNews(msg) {
        const techHints = [
            '해커뉴스', 'hacker news', 'hn', '기술 뉴스', 'tech news',
            '개발자', '프로그래밍', '코딩', '스타트업', '실리콘밸리',
            'developer', 'programming', 'startup', 'silicon valley'
        ];
        const lower = msg.toLowerCase();
        return techHints.some(h => lower.includes(h));
    },

    // ============================================================
    // 키워드/엔티티 추출
    // ============================================================

    _extractKeyword(message) {
        const cleaned = message
            .replace(/[??.!,~\n\r]/g, ' ')
            .replace(/\b(는|은|가|이|을|를|에|의|로|으로|와|과|도|만|야|요|까|지|면|어|아|해|줘|해줘|알려줘|뭐|무엇|어떻게|왜|언제|어디|검색|찾아|알아봐)\b/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return cleaned.split(/\s+/).slice(0, 4).join(' ') || message.slice(0, 30);
    },

    _detectSubreddit(msg) {
        const subs = {
            'wallstreetbets': ['wallstreetbets', 'wsb'],
            'investing': ['investing'],
            'games': ['게임 추천', 'games'],
            'gaming': ['게이밍'],
            'soccer': ['축구', 'soccer', 'epl'],
            'baseball': ['야구', 'baseball', 'mlb'],
            'nba': ['농구', 'nba', 'basketball'],
            'personalfinance': ['재테크', 'personalfinance'],
            'stocks': ['주식', 'stocks'],
            'CryptoCurrency': ['코인', 'cryptocurrency'],
            'leagueoflegends': ['롤 ', 'lol', 'leagueoflegends'],
            'wow': ['와우', 'worldofwarcraft'],
            'eldenring': ['엘든링', 'eldenring', '엘든'],
            'Minecraft': ['마인크래프트', 'minecraft', '마인']
        };
        for (const [sub, keywords] of Object.entries(subs)) {
            if (keywords.some(k => msg.includes(k))) return sub;
        }
        return null;
    },

    _isAcademicQuery(msg) {
        const academic = ['연구', '논문', 'paper', 'research', 'study', '임상', '효능', '부작용',
                         'effect', 'efficacy', 'clinical', '메커니즘', 'mechanism', '시험대상'];
        return academic.some(k => msg.includes(k));
    },

    _detectKoreanStock(msg) {
        const stocks = {
            '005930': ['삼성전자', 'samsung'],
            '000660': ['sk하이닉스', 'hynix', '하이닉스'],
            '035420': ['naver', '네이버'],
            '051910': ['lg화학', 'lg chem'],
            '006400': ['삼성sdi', 'samsung sdi'],
            '373220': ['lg에너지솔루션', 'lg energy'],
            '207940': ['삼성바이오로직스', 'samsung biologics']
        };
        for (const [sym, keywords] of Object.entries(stocks)) {
            if (keywords.some(k => msg.includes(k))) return sym;
        }
        return null;
    },

    _detectUrl(message) {
        const match = message.match(/https?:\/\/[^\s<>"']+/);
        return match ? match[0] : null;
    },

    _detectCoin(msg) {
        const coins = {
            'bitcoin': ['비트코인', 'bitcoin', 'btc'],
            'ethereum': ['이더리움', 'ethereum', 'eth'],
            'solana': ['솔라나', 'solana', 'sol'],
            'ripple': ['리플', 'ripple', 'xrp'],
            'dogecoin': ['도지코인', 'dogecoin', 'doge']
        };
        for (const [id, keywords] of Object.entries(coins)) {
            if (keywords.some(k => msg.includes(k))) return id;
        }
        return null;
    },

    _detectStockSymbol(msg) {
        const symbols = {
            'AAPL': ['애플', 'apple', 'aapl'],
            'TSLA': ['테슬라', 'tesla', 'tsla'],
            'NVDA': ['엔비디아', 'nvidia', 'nvda'],
            'MSFT': ['마이크로소프트', 'microsoft', 'msft'],
            'GOOGL': ['구글', 'google', 'googl']
        };
        for (const [sym, keywords] of Object.entries(symbols)) {
            if (keywords.some(k => msg.includes(k))) return sym;
        }
        return null;
    }
};

window.Tools = Tools;
