/**
 * tool-handlers.js — 다앎쥐 에이전트 도구 API 호출 (메인 프로세스)
 *
 * CORS 우회를 위해 메인 프로세스에서 HTTP 요청 실행.
 * 모든 핸들러는 registerToolHandlers 안에 정의되어 httpGet에 접근 가능.
 */
const https = require('https');
const http = require('http');
const fs = require('fs');
const path = require('path');

function registerToolHandlers(ctx, ipcMain) {

    // 에이전트 데이터 로드 (agents.json)
    ipcMain.handle('load-agents', async () => {
        try {
            const agentsPath = path.join(__dirname, '..', 'data', 'agents.json');
            const data = fs.readFileSync(agentsPath, 'utf-8');
            return { success: true, agents: JSON.parse(data) };
        } catch (error) {
            return { success: false, error: error.message, agents: [] };
        }
    });

    /**
     * 범용 HTTP GET — 리다이렉트 추적 + User-Agent + 타임아웃 지원
     * 대부분의 API가 User-Agent가 없으면 403 차단하므로 기본 UA 포함.
     */
    function httpGet(url, options = {}) {
        const headers = Object.assign({
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'application/json, text/html, application/xml, */*'
        }, options.headers || {});

        const timeout = options.timeout || 10000;
        const maxRedirects = options.maxRedirects || 5;

        return new Promise((resolve, reject) => {
            function doRequest(targetUrl, redirectsLeft) {
                const lib = targetUrl.startsWith('https') ? https : http;
                const req = lib.get(targetUrl, { headers }, (res) => {
                    // 리다이렉트 처리 (301, 302, 303, 307, 308)
                    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectsLeft > 0) {
                        res.resume(); // 응답 본체 소비
                        let nextUrl = res.headers.location;
                        // 상대경로면 절대경로로 변환
                        if (nextUrl.startsWith('/')) {
                            const parsed = new URL(targetUrl);
                            nextUrl = parsed.protocol + '//' + parsed.host + nextUrl;
                        }
                        return doRequest(nextUrl, redirectsLeft - 1);
                    }
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => {
                        resolve({ ok: res.statusCode < 400, status: res.statusCode, data, raw: data });
                    });
                });
                req.on('error', reject);
                req.setTimeout(timeout, () => { req.destroy(); reject(new Error('timeout')); });
            }
            doRequest(url, maxRedirects);
        });
    }

    /**
     * JSON 안전 파싱 — 실패 시 원본 문자열 반환
     */
    function tryParseJSON(text) {
        try { return JSON.parse(text); } catch { return null; }
    }

    /**
     * HTML 엔티티/CDATA 제거
     */
    function cleanText(s) {
        return s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, '').trim();
    }

    // ============================================================
    // 도구 디스패처
    // ============================================================
    ipcMain.handle('tool-call', async (event, toolName, params) => {
        try {
            switch (toolName) {
                case 'web-search':      return await handleWebSearch(params);
                case 'crypto-price':    return await handleCryptoPrice(params);
                case 'stock-price':     return await handleStockPrice(params);
                case 'news-search':     return await handleNewsSearch(params);
                case 'jina-reader':     return await handleJinaReader(params);
                case 'google-news':     return await handleGoogleNews(params);
                case 'hacker-news':     return await handleHackerNews(params);
                case 'wikipedia':       return await handleWikipedia(params);
                case 'reddit':          return await handleReddit(params);
                case 'arxiv':           return await handleArxiv(params);
                case 'searxng':         return await handleSearxng(params);
                case 'naver-stock':     return await handleNaverStock(params);
                default: return { success: false, error: 'unknown tool: ' + toolName };
            }
        } catch (error) {
            console.warn('[Tools] ' + toolName + ' 예외:', error.message);
            return { success: false, error: error.message };
        }
    });

    // ============================================================
    // 웹 검색: DuckDuckGo HTML 스크래핑 (Instant Answer는 빈 결과 많음)
    // 결과가 비면 Wikipedia 요약으로 폴백.
    // ============================================================
    async function handleWebSearch(params) {
        const query = params.query || '';
        const q = encodeURIComponent(query);
        const results = [];

        // 1차: DuckDuckGo HTML 스크래핑
        try {
            const resp = await httpGet(`https://html.duckduckgo.com/html/?q=${q}`);
            if (resp.ok && resp.raw) {
                const text = resp.raw;
                // 결과 링크 + 제목 추출
                const regex = /<a rel="nofollow" class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
                let match;
                while ((match = regex.exec(text)) !== null && results.length < 5) {
                    const title = cleanText(match[2]);
                    if (title && title.length > 2) {
                        results.push({
                            title: title,
                            url: match[1],
                            snippet: '' // DuckDuckGo HTML은 snippet이 별도 클래스
                        });
                    }
                }
                // snippet 추출
                const snipRegex = /<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
                let sIdx = 0;
                while ((match = snipRegex.exec(text)) !== null && sIdx < results.length) {
                    results[sIdx].snippet = cleanText(match[1]).slice(0, 200);
                    sIdx++;
                }
            }
        } catch (e) { console.warn('[web-search] DDG 실패:', e.message); }

        // 2차: 결과가 없으면 Wikipedia 한국어 요약으로 폴백
        if (results.length === 0) {
            try {
                const wiki = await handleWikipedia({ query: query, lang: 'ko' });
                if (wiki.success && wiki.data && wiki.data.extract) {
                    results.push({
                        title: wiki.data.title,
                        snippet: wiki.data.extract.slice(0, 300),
                        url: wiki.data.url
                    });
                }
            } catch (e) { /* 폴백 실패해도 진행 */ }
        }

        return { success: true, data: results };
    }

    // ============================================================
    // CoinGecko — 코인 시세 (User-Agent 필수)
    // ============================================================
    async function handleCryptoPrice(params) {
        const coinId = params.coinId || 'bitcoin';
        const url = `https://api.coingecko.com/api/v3/simple/price?ids=${coinId}&vs_currencies=usd,krw&include_24hr_change=true&include_market_cap=true`;
        const resp = await httpGet(url);
        const json = tryParseJSON(resp.data);
        if (!json || !json[coinId]) return { success: false, error: 'price fetch failed: ' + resp.status };

        const p = json[coinId];
        return {
            success: true,
            data: {
                coin: coinId,
                usd: p.usd,
                krw: p.krw,
                change_24h: p.usd_24hr_change,
                market_cap: p.usd_market_cap
            }
        };
    }

    // ============================================================
    // Alpha Vantage — 해외 주식 시세 (사용자 API 키 필요)
    // ============================================================
    async function handleStockPrice(params) {
        const symbol = params.symbol || 'AAPL';
        const apiKey = params.apiKey;
        if (!apiKey) return { success: false, error: 'API key required' };
        const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${symbol}&apikey=${apiKey}`;
        const resp = await httpGet(url);
        const json = tryParseJSON(resp.data);
        if (!json) return { success: false, error: 'stock fetch failed' };
        const quote = json['Global Quote'] || {};
        if (!quote['05. price']) return { success: false, error: 'no data for symbol' };
        return {
            success: true,
            data: {
                symbol: quote['01. symbol'],
                price: parseFloat(quote['05. price']),
                change: parseFloat(quote['09. change']),
                changePercent: quote['10. change percent']
            }
        };
    }

    // ============================================================
    // GNews — 뉴스 검색 (사용자 API 키 필요)
    // ============================================================
    async function handleNewsSearch(params) {
        const query = encodeURIComponent(params.query || '');
        const apiKey = params.apiKey;
        const lang = params.lang || 'ko';
        if (!apiKey) return { success: false, error: 'API key required' };
        const url = `https://gnews.io/api/v4/search?q=${query}&lang=${lang}&max=5&apikey=${apiKey}`;
        const resp = await httpGet(url);
        const json = tryParseJSON(resp.data);
        if (!json || !json.articles) return { success: false, error: 'news fetch failed: ' + resp.status };
        const articles = json.articles.map(a => ({
            title: a.title,
            description: a.description,
            url: a.url,
            publishedAt: a.publishedAt
        }));
        return { success: true, data: articles };
    }

    // ============================================================
    // Jina Reader — URL → Markdown 추출 (무료, 키 불필요)
    // ============================================================
    async function handleJinaReader(params) {
        const url = params.url || '';
        if (!url) return { success: false, error: 'url required' };
        const resp = await httpGet('https://r.jina.ai/' + url);
        if (!resp.ok) return { success: false, error: 'jina reader failed: ' + resp.status };
        const text = typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data);
        return { success: true, data: { url: params.url, markdown: text.slice(0, 3000) } };
    }

    // ============================================================
    // Google News RSS — 뉴스 검색 (키 불필요, 한국어 지원)
    // ============================================================
    async function handleGoogleNews(params) {
        const query = params.query || '';
        const q = encodeURIComponent(query);
        const lang = params.lang || 'ko';
        const gl = lang === 'ko' ? 'KR' : 'US';
        const hl = lang === 'ko' ? 'ko' : 'en';
        const ceid = lang === 'ko' ? 'KR:ko' : 'US:en';
        const url = `https://news.google.com/rss/search?q=${q}&hl=${hl}&gl=${gl}&ceid=${ceid}`;
        const resp = await httpGet(url);
        if (!resp.ok) return { success: false, error: 'google news failed: ' + resp.status };
        const text = resp.raw || '';
        const items = [];
        const regex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<description>([\s\S]*?)<\/description>/g;
        let match;
        while ((match = regex.exec(text)) !== null && items.length < 5) {
            items.push({
                title: cleanText(match[1]),
                link: match[2].trim(),
                snippet: cleanText(match[3]).slice(0, 200)
            });
        }
        return { success: true, data: items };
    }

    // ============================================================
    // Hacker News — Algolia 검색 API (키 불필요)
    // ============================================================
    async function handleHackerNews(params) {
        const query = params.query;
        if (query) {
            const q = encodeURIComponent(query);
            const resp = await httpGet(`https://hn.algolia.com/api/v1/search?query=${q}&tags=story&hitsPerPage=5`);
            const json = tryParseJSON(resp.data);
            if (!json) return { success: false, error: 'hn search failed' };
            const hits = (json.hits || []).map(h => ({
                title: h.title || h.story_title || '',
                url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
                points: h.points,
                snippet: `Points: ${h.points || 0}, Comments: ${h.num_comments || 0}`
            }));
            return { success: true, data: hits };
        }
        // 검색어 없으면 top stories
        const resp = await httpGet('https://hacker-news.firebaseio.com/v0/topstories.json');
        const ids = tryParseJSON(resp.data) || [];
        const stories = [];
        for (const id of ids.slice(0, 5)) {
            const s = await httpGet(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);
            const sJson = tryParseJSON(s.data);
            if (sJson) {
                stories.push({
                    title: sJson.title,
                    url: sJson.url || `https://news.ycombinator.com/item?id=${id}`,
                    points: sJson.score,
                    snippet: `Points: ${sJson.score}, Comments: ${sJson.descendants || 0}`
                });
            }
        }
        return { success: true, data: stories };
    }

    // ============================================================
    // Wikipedia — 요약 조회 (User-Agent 필수)
    // ============================================================
    async function handleWikipedia(params) {
        const title = encodeURIComponent(params.query || params.title || '');
        const lang = params.lang || 'ko';
        const resp = await httpGet(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${title}`);
        if (!resp.ok) return { success: false, error: 'wikipedia failed: ' + resp.status };
        const d = tryParseJSON(resp.data);
        if (!d) return { success: false, error: 'wikipedia parse failed' };
        return {
            success: true,
            data: {
                title: d.title,
                extract: d.extract,
                url: d.content_urls?.desktop?.page || ''
            }
        };
    }

    // ============================================================
    // Reddit — 서브레딧 JSON API (차단 우회: 전용 UA + RSS 폴백)
    // ============================================================
    async function handleReddit(params) {
        const sub = encodeURIComponent(params.subreddit || 'all');
        // 1차: JSON API (전용 User-Agent로 차단 회피)
        try {
            const resp = await httpGet(`https://www.reddit.com/r/${sub}/hot.json?limit=5`, {
                headers: {
                    'User-Agent': '다앎쥐/0.1 (desktop AI assistant; by pixelsage)',
                    'Accept': 'application/json'
                }
            });
            if (resp.ok) {
                const json = tryParseJSON(resp.data);
                if (json && json.data && json.data.children) {
                    const items = json.data.children.map(c => ({
                        title: c.data.title,
                        url: 'https://www.reddit.com' + c.data.permalink,
                        score: c.data.score,
                        snippet: (c.data.selftext || '').slice(0, 150)
                    }));
                    return { success: true, data: items };
                }
            }
        } catch (e) { /* JSON 실패 시 RSS 폴백 */ }

        // 2차: RSS 폴백 (더 관대함)
        try {
            const resp = await httpGet(`https://www.reddit.com/r/${sub}/hot.rss?limit=5`);
            if (resp.ok) {
                const text = resp.raw || '';
                const items = [];
                const regex = /<entry>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link[^>]*href="([^"]+)"[\s\S]*?<content[^>]*>([\s\S]*?)<\/content>/g;
                let match;
                while ((match = regex.exec(text)) !== null && items.length < 5) {
                    items.push({
                        title: cleanText(match[1]),
                        url: match[2].trim(),
                        score: 0,
                        snippet: cleanText(match[3]).slice(0, 150)
                    });
                }
                if (items.length > 0) return { success: true, data: items };
            }
        } catch (e) { /* 최종 실패 */ }

        return { success: false, error: 'reddit blocked (use RSS fallback or try later)' };
    }

    // ============================================================
    // arXiv — 학술 논문 검색 (https 사용, 리다이렉트 처리)
    // ============================================================
    async function handleArxiv(params) {
        const query = encodeURIComponent(params.query || '');
        const resp = await httpGet(`https://export.arxiv.org/api/query?search_query=all:${query}&max_results=3`);
        if (!resp.ok) return { success: false, error: 'arxiv failed: ' + resp.status };
        const text = resp.raw || '';
        const items = [];
        const regex = /<entry>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<summary>([\s\S]*?)<\/summary>[\s\S]*?<id>([\s\S]*?)<\/id>/g;
        let match;
        while ((match = regex.exec(text)) !== null && items.length < 3) {
            items.push({
                title: match[1].trim(),
                url: match[3].trim(),
                snippet: match[2].trim().slice(0, 300)
            });
        }
        return { success: true, data: items };
    }

    // ============================================================
    // SearXNG — 메타 검색 (공개 인스턴스)
    // ============================================================
    async function handleSearxng(params) {
        const query = encodeURIComponent(params.query || '');
        const resp = await httpGet(`https://search.mdosch.de/search?q=${query}&format=json`);
        if (!resp.ok) return { success: false, error: 'searxng failed: ' + resp.status };
        const json = tryParseJSON(resp.data);
        if (!json || !json.results) return { success: false, error: 'searxng parse failed' };
        const results = json.results.slice(0, 5).map(r => ({
            title: r.title,
            url: r.url,
            snippet: r.content || ''
        }));
        return { success: true, data: results };
    }

    // ============================================================
    // Naver Finance — 한국 주식 시세 (비공식 JSON)
    // ============================================================
    async function handleNaverStock(params) {
        const symbol = params.symbol || '005930';
        const startTime = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10).replace(/-/g, '');
        const url = `https://api.finance.naver.com/siseJson.naver?symbol=${symbol}&requestType=1&startTime=${startTime}&timeframe=day`;
        const resp = await httpGet(url);
        if (!resp.ok) return { success: false, error: 'naver finance failed: ' + resp.status };
        const text = resp.raw || '';
        return {
            success: true,
            data: {
                symbol: symbol,
                recentData: text.slice(0, 600)
            }
        };
    }
}

module.exports = { registerToolHandlers };
