/**
 * chat.js — 다앎쥐 공유 채팅 모듈 (DOM 독립적)
 *
 * panel-ui.js(6탭 패널)와 mascot-chat.js(인라인 말풍선) 모두에서 사용.
 * 스트리밍 SSE + 도구 실행 파이프라인을 콜백 기반으로 제공.
 */
(function () {
    'use strict';

    /**
     * 에이전트 도구 결과를 텍스트 컨텍스트로 변환 (panel-ui.js에서 추출)
     */
    function formatToolResults(results) {
        if (!results || results.length === 0) return '';
        return results.map(r => {
            if (r.tool === 'web-search') {
                return '웹 검색 (' + r.query + '):\n' + r.data.map(d => '- ' + d.title + ': ' + (d.snippet || '').slice(0, 200)).join('\n');
            }
            if (r.tool === 'crypto-price') {
                const d = r.data;
                return '코인 시세 (' + r.coin + '): $' + d.usd + ' / ' + Math.round(d.krw) + '원 (24h: ' + (d.change_24h || 0).toFixed(1) + '%)';
            }
            if (r.tool === 'stock-price') {
                const d = r.data;
                return '주식 시세 (' + d.symbol + '): $' + d.price + ' (' + d.changePercent + ')';
            }
            if (r.tool === 'news-search') {
                return '뉴스:\n' + r.data.map(n => '- ' + n.title + ' (' + (n.publishedAt || '').slice(0, 10) + ')').join('\n');
            }
            if (r.tool === 'google-news') {
                return 'Google News:\n' + r.data.map(n => '- ' + n.title + '\n  ' + (n.snippet || '').slice(0, 150)).join('\n');
            }
            if (r.tool === 'hacker-news') {
                return 'Hacker News:\n' + r.data.map(n => '- ' + n.title + ' (' + (n.snippet || '') + ')').join('\n');
            }
            if (r.tool === 'wikipedia') {
                const d = r.data;
                return '위키백과 (' + (d.title || '') + '):\n' + (d.extract || '').slice(0, 500);
            }
            if (r.tool === 'reddit') {
                return 'Reddit (r/' + (r.subreddit || '') + '):\n' + r.data.map(p => '- ' + p.title).join('\n');
            }
            if (r.tool === 'arxiv') {
                return '학술 논문:\n' + r.data.map(p => '- ' + p.title + '\n  ' + (p.snippet || '').slice(0, 200)).join('\n');
            }
            if (r.tool === 'naver-stock') {
                const d = r.data;
                return '네이버 주식 (' + (d.symbol || '') + '):\n' + (d.recentData || '').slice(0, 400);
            }
            if (r.tool === 'jina-reader') {
                const d = r.data;
                return '웹페이지 (' + (d.url || '') + '):\n' + (d.markdown || '').slice(0, 500);
            }
            if (r.tool === 'searxng') {
                return 'SearXNG 검색:\n' + r.data.map(s => '- ' + s.title + ': ' + (s.snippet || '').slice(0, 150)).join('\n');
            }
            return JSON.stringify(r.data).slice(0, 500);
        }).join('\n\n');
    }

    /**
     * HTTP 상태 코드 → 친절한 에러 메시지 (한/영)
     */
    function errorMessage(status, lang) {
        const ko = lang !== 'en';
        const map = {
            429: ko
                ? '지금 너무 많이 호출했어요. 잠시만(1~2분) 기다렸다가 다시 시도해주세요.'
                : 'Too many requests right now. Please wait 1-2 minutes and try again.',
            402: ko
                ? '결제가 필요해요. 사이트에서 크레딧을 충전하거나 요금제를 확인해주세요.'
                : 'Payment required. Please add credits or check your plan.',
            401: ko
                ? 'API 키가 올바르지 않아요. 설정에서 키를 다시 확인해주세요.'
                : 'Invalid API key. Please check your key in Settings.',
            403: ko
                ? '접근 권한이 없어요. 요금제나 키 권한을 확인해주세요.'
                : 'Access forbidden. Please check your plan or key permissions.',
            404: ko
                ? '요청한 주소나 모델을 찾을 수 없어요. 설정을 확인해주세요.'
                : 'The endpoint or model was not found. Check your settings.',
            0: ko
                ? '인터넷 연결을 확인해주세요.'
                : 'Please check your internet connection.'
        };
        return map[status] || (ko
            ? '오류가 발생했어요 (코드 ' + status + '). 잠시 후 다시 시도해주세요.'
            : 'An error occurred (code ' + status + '). Please try again later.');
    }

    /**
     * 스트리밍 채팅 — 다앎쥐 공통 채팅 엔진
     *
     * @param {Object} opts
     * @param {Object} opts.config          - { apiKey, baseURL, modelName, agentApiKeys, uiLanguage }
     * @param {Object} opts.agent           - 활성 에이전트 ({ systemPrompt, tools, ... })
     * @param {Array}  opts.messages        - 대화 기록 [{role, content}, ...]
     * @param {string} opts.lang            - 'ko' | 'en'
     * @param {Function} [opts.onToolStart] - 도구 실행 시작 시 호출
     * @param {Function} [opts.onToken]     - 토큰 수신 시 (accumulatedText)
     * @param {Function} [opts.onDone]      - 완료 시 (fullText)
     * @param {Function} [opts.onError]     - 에러 시 (message)
     * @param {AbortSignal} [opts.signal]   - 중단용
     * @returns {Promise<string>}           - 전체 응답 텍스트
     */
    async function streamChat(opts) {
        const { config, agent, messages, lang } = opts;
        const onToken = opts.onToken || (() => {});
        const onDone = opts.onDone || (() => {});
        const onError = opts.onError || ((msg) => console.warn('[Chat]', msg));
        const onToolStart = opts.onToolStart || (() => {});
        const signal = opts.signal;

        // 활성 에이전트의 시스템 프롬프트 사용
        let sysPrompt = agent ? agent.systemPrompt : '';
        if (!sysPrompt) {
            sysPrompt = (lang !== 'en')
                ? 'You are 다앎쥐, a friendly and knowledgeable friend who chats with the user in a warm, polite tone (Korean 해요체). Reply in Korean unless the user writes in another language. Be concise (3 sentences max), clear, and use no emoji, no markdown. Plain text only.'
                : 'You are 다앎쥐, a friendly and knowledgeable friend who chats with the user in a warm, polite tone. Be concise (3 sentences max), clear, and use no emoji, no markdown. Plain text only.';
        }

        // 에이전트 도구 실행
        const userMsg = messages.length > 0 ? messages[messages.length - 1].content : '';
        let toolContext = '';
        if (agent && agent.tools && agent.tools.length > 0 && window.Tools) {
            onToolStart();
            try {
                const agentApiKeys = config.agentApiKeys || {};
                const toolResults = await window.Tools.runTools(agent.tools, userMsg, agentApiKeys);
                if (toolResults.length > 0) {
                    const formatted = formatToolResults(toolResults);
                    if (formatted) toolContext = '\n\n[실시간 도구 결과]\n' + formatted;
                }
            } catch (e) {
                console.warn('[Chat] 도구 실행 실패:', e);
            }
        }

        const finalSysPrompt = toolContext
            ? sysPrompt + '\n\nUse this real-time data to inform your response:' + toolContext
            : sysPrompt;

        const body = {
            model: config.modelName || 'glm-4.7',
            messages: [{ role: 'system', content: finalSysPrompt }, ...messages],
            stream: true,
            temperature: 0.7
        };

        const baseURL = (config.baseURL || 'https://api.z.ai/api/coding/paas/v4').replace(/\/+$/, '');
        const url = baseURL + '/chat/completions';

        const fetchOpts = {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + config.apiKey
            },
            body: JSON.stringify(body)
        };
        if (signal) fetchOpts.signal = signal;

        let streamingText = '';

        try {
            const resp = await fetch(url, fetchOpts);

            if (!resp.ok) {
                onError(errorMessage(resp.status, lang));
                return '';
            }

            const reader = resp.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            let stopped = false;

            while (!stopped) {
                if (signal && signal.aborted) break;
                const { done, value } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                let idx;
                while ((idx = buffer.indexOf('\n')) !== -1) {
                    let line = buffer.slice(0, idx).trim();
                    buffer = buffer.slice(idx + 1);
                    if (!line.startsWith('data:')) continue;
                    const data = line.slice(5).trim();
                    if (data === '[DONE]') {
                        stopped = true;
                        break;
                    }
                    try {
                        const json = JSON.parse(data);
                        const piece = json.choices?.[0]?.delta?.content || '';
                        if (piece) {
                            streamingText += piece;
                            onToken(streamingText);
                        }
                    } catch (e) { /* 부분 JSON 무시 */ }
                }
            }

            onDone(streamingText);
            return streamingText;
        } catch (err) {
            if (err.name === 'AbortError') {
                // 중단 시 부분 응답이라도 반환
                onDone(streamingText);
                return streamingText;
            }
            onError(errorMessage(0, lang));
            return '';
        }
    }

    // 전역 노출
    window.DaallnjuiChat = {
        streamChat,
        errorMessage,
        formatToolResults
    };
})();
