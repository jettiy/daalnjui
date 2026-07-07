/**
 * panel-ui.js — PixelSage 말풍선 패널 UI 컨트롤러
 * 6개 탭(대화/학습/사용량/에이전트/설정/동기화)을 관리.
 */
(function () {
    'use strict';

    // ---------- i18n (간단 인메모리, ko/en) ----------
    const STR = {
        ko: {
            title: '다앎쥐',
            chat: '대화', learn: '학습', usage: '사용량',
            agents: '에이전트', settings: '설정', sync: '동기화',
            placeholder: '메시지를 입력하세요...',
            empty: '대화를 시작해보세요!',
            you: '나', thinking: '생각하는 중...',
            send: '보내기', stop: '정지', save: '저장',
            session: '이번 세션', today: '오늘', month: '이번 달',
            tokIn: '입력 토큰', tokOut: '출력 토큰', cost: '예상 비용',
            provider: 'AI 제공자', model: '모델', apiKey: 'API 키',
            keyHint: '키는 이 컴퓨터에 암호화되어 저장됩니다.',
            export: '내보내기', imp: '가져오기',
            syncNote: '이 기능은 곧 추가될 예정입니다. (모바일 앱 연동 준비 중)',
            noKey: 'API 키가 아직 설정되지 않았어요. 설정에서 키를 입력해주세요.',
            saved: '저장됨',
            language: '언어',
            createAgent: '+ 새 에이전트 만들기'
        },
        en: {
            title: '다앎쥐',
            chat: 'Chat', learn: 'Learn', usage: 'Usage',
            agents: 'Agents', settings: 'Settings', sync: 'Sync',
            placeholder: 'Type a message...',
            empty: 'Start a conversation!',
            you: 'You', thinking: 'Thinking...',
            send: 'Send', stop: 'Stop', save: 'Save',
            session: 'This session', today: 'Today', month: 'This month',
            tokIn: 'Input tokens', tokOut: 'Output tokens', cost: 'Estimated cost',
            provider: 'AI Provider', model: 'Model', apiKey: 'API Key',
            keyHint: 'The key is stored encrypted on this computer.',
            export: 'Export', imp: 'Import',
            syncNote: 'This feature is coming soon. (Mobile app integration in progress)',
            noKey: 'No API key set yet. Please enter your key in Settings.',
            saved: 'Saved',
            language: 'Language',
            createAgent: '+ Create new agent'
        }
    };
    let lang = 'ko';
    function t(key) { return (STR[lang] && STR[lang][key]) || STR.en[key] || key; }

    // ---------- 상태 ----------
    let currentTab = 'chat';
    let config = null;
    let messages = [];          // 채팅 기록 {role, content}
    let streaming = false;
    let streamingEl = null;
    let streamingText = '';
    let sessionUsage = { in: 0, out: 0, cost: 0 };
    let agents = [];            // 에이전트 목록 (agents.json에서 로드)
    let activeAgent = null;     // 현재 선택된 에이전트
    let agentApiKeys = {};      // 에이전트별 API 키 (사용자가 등록)

    // ---------- 에이전트 로드 ----------
    async function loadAgents() {
        try {
            const result = await window.electronAPI.loadAgents();
            if (result.success && result.agents) {
                agents = result.agents;
            } else {
                console.warn('[PixelSage] agents.json 로드 실패:', result.error);
                agents = [];
            }
            // 활성 에이전트: config에서 복원, 없으면 첫 번째(일반)
            const savedId = config.activeAgentId || 'general';
            activeAgent = agents.find(a => a.id === savedId) || agents[0] || null;
            // 저장된 에이전트 API 키 로드
            if (config.agentApiKeys) agentApiKeys = config.agentApiKeys;
            // 시작 시 활성 에이전트의 마스코트 이미지 적용
            if (activeAgent && activeAgent.image && window.electronAPI && window.electronAPI.setMascotImage) {
                window.electronAPI.setMascotImage(activeAgent.image);
            }
        } catch (e) {
            console.warn('[PixelSage] agents.json 로드 실패:', e);
            activeAgent = { id: 'general', name: '일반', nameEn: 'General', systemPrompt: '', tools: [] };
        }
    }

    // ---------- 초기화 ----------
    async function init() {
        try {
            config = await window.electronAPI.loadConfig();
            lang = config.uiLanguage || 'ko';
        } catch (e) {
            lang = 'ko';
        }
        await loadAgents();
        applyI18n();
        bindTabs();
        bindChat();
        bindSettings();
        bindSync();
        bindClose();
        bindHeaderDrag();
        refreshSettings();
        refreshUsage();
        refreshAgents();
        updateAgentIndicator();
    }

    function applyI18n() {
        document.getElementById('panel-title').textContent = t('title');
        document.querySelectorAll('.tab-btn').forEach(btn => {
            const key = btn.dataset.tab;
            btn.textContent = t(key);
        });
        // 채팅 DOM은 이제 다앎쥐 본체에 있으므로 null 체크
        const chatInput = document.getElementById('chat-input');
        if (chatInput) chatInput.placeholder = t('placeholder');
        const sendBtn = document.getElementById('send-btn');
        if (sendBtn) sendBtn.textContent = t('send');
        const stopBtn = document.getElementById('stop-btn');
        if (stopBtn) stopBtn.textContent = t('stop');
        document.getElementById('save-key-btn').textContent = t('save');
        document.getElementById('export-btn').textContent = t('export');
        document.getElementById('import-btn').textContent = t('imp');
        document.querySelector('#view-settings .settings-row:nth-child(1) label').textContent = t('provider');
        document.querySelector('#view-settings .settings-row:nth-child(2) label').textContent = t('model');
        document.querySelector('#view-settings .settings-row:nth-child(3) label').textContent = t('apiKey');
        document.querySelector('.settings-hint').textContent = t('keyHint');
        document.querySelector('.sync-note').textContent = t('syncNote');
    }

    // ---------- 탭 전환 ----------
    function bindTabs() {
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => switchTab(btn.dataset.tab));
        });
    }

    function switchTab(tab) {
        currentTab = tab;
        document.querySelectorAll('.tab-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.tab === tab);
        });
        document.querySelectorAll('.view').forEach(v => {
            v.classList.toggle('active', v.id === 'view-' + tab);
        });
        if (tab === 'usage') refreshUsage();
        if (tab === 'settings') refreshSettings();
    }

    // ---------- 채팅 ----------
    let abortController = null;

    function bindChat() {
        // 채팅은 이제 다앎쥐 본체(desktop-pet.html)에서 처리.
        // 이 패널은 설정/에이전트 관리 전용이므로 채팅 DOM이 없으면 스킵.
        const input = document.getElementById('chat-input');
        if (!input) return;
        const sendBtn = document.getElementById('send-btn');
        const stopBtn = document.getElementById('stop-btn');
        sendBtn.addEventListener('click', sendMessage);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });
        stopBtn.addEventListener('click', () => {
            if (abortController) {
                abortController.abort();
                abortController = null;
            }
            streaming = false;
            setStreamingUI(false);
        });
    }

    function addMsg(role, text) {
        const log = document.getElementById('chat-log');
        const wrapper = document.createElement('div');
        wrapper.className = 'chat-msg ' + role;
        wrapper.textContent = text;
        // assistant 메시지에 복사 버튼 추가
        if (role === 'assistant' && text) {
            const copyBtn = document.createElement('button');
            copyBtn.className = 'copy-btn';
            copyBtn.textContent = '복사';
            copyBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(text).then(() => {
                    copyBtn.textContent = '복사됨';
                    setTimeout(() => copyBtn.textContent = '복사', 1000);
                });
            });
            wrapper.appendChild(copyBtn);
        }
        log.appendChild(wrapper);
        log.scrollTop = log.scrollHeight;
        return wrapper;
    }

    // 스트리밍 완료된 메시지에 복사 버튼 추가
    function addCopyButton(el, text) {
        if (!el || el.querySelector('.copy-btn')) return;
        const copyBtn = document.createElement('button');
        copyBtn.className = 'copy-btn';
        copyBtn.textContent = lang === 'ko' ? '복사' : 'Copy';
        copyBtn.addEventListener('click', () => {
            navigator.clipboard.writeText(text).then(() => {
                copyBtn.textContent = lang === 'ko' ? '복사됨' : 'Copied';
                setTimeout(() => copyBtn.textContent = lang === 'ko' ? '복사' : 'Copy', 1000);
            });
        });
        el.appendChild(copyBtn);
    }

    function setStreamingUI(active) {
        document.getElementById('send-btn').disabled = active;
        document.getElementById('stop-btn').classList.toggle('active', active);
        document.getElementById('chat-input').disabled = active;
    }

    async function sendMessage() {
        const input = document.getElementById('chat-input');
        const text = input.value.trim();
        if (!text || streaming) return;
        input.value = '';

        // API 키 확인
        if (!config.apiKey) {
            addMsg('system', t('noKey'));
            return;
        }

        addMsg('user', text);
        messages.push({ role: 'user', content: text });

        // 응답 자리 확보
        streamingEl = addMsg('assistant', '');
        streamingText = '';
        streaming = true;
        setStreamingUI(true);

        await callLLM();
    }

    // ---------- Z.ai / OpenAI 호환 스트리밍 호출 (chat.js 모듈 위임) ----------
    async function callLLM() {
        if (!window.DaallnjuiChat) {
            streamingEl.textContent = '채팅 모듈 로드 실패';
            streamingEl.classList.add('system');
            return;
        }

        abortController = new AbortController();

        await window.DaallnjuiChat.streamChat({
            config,
            agent: activeAgent,
            messages,
            lang,
            signal: abortController.signal,
            onToolStart: () => {
                if (activeAgent && activeAgent.tools && activeAgent.tools.length > 0) {
                    streamingEl.textContent = '검색 중...';
                }
            },
            onToken: (text) => {
                streamingEl.classList.remove('system');
                streamingText = text;
                streamingEl.textContent = text;
                scrollChatLog();
            },
            onDone: (fullText) => {
                streamingText = fullText;
                streamingEl.textContent = fullText;
                if (fullText) {
                    messages.push({ role: 'assistant', content: fullText });
                    addCopyButton(streamingEl, fullText);
                }
                scrollChatLog();
            },
            onError: (msg) => {
                streamingEl.textContent = '';
                streamingEl.classList.add('system');
                streamingEl.textContent = msg;
            }
        });

        streaming = false;
        setStreamingUI(false);
        abortController = null;
        refreshUsage();
    }

    function scrollChatLog() {
        const log = document.getElementById('chat-log');
        if (log) log.scrollTop = log.scrollHeight;
    }

    // ---------- 사용량 (더미, M4에서 실제 데이터) ----------
    function refreshUsage() {
        const el = document.getElementById('usage-content');
        if (!el) return;
        const sections = [
            { key: 'session', data: sessionUsage },
            { key: 'today', data: { in: 0, out: 0, cost: 0 } },
            { key: 'month', data: { in: 0, out: 0, cost: 0 } }
        ];
        el.innerHTML = sections.map(s => `
            <div class="usage-section">
                <h3>${t(s.key)}</h3>
                <div class="usage-row"><span>${t('tokIn')}</span><span>${s.data.in.toLocaleString()}</span></div>
                <div class="usage-row"><span>${t('tokOut')}</span><span>${s.data.out.toLocaleString()}</span></div>
                <div class="usage-row"><span>${t('cost')}</span><span class="cost">${lang === 'ko' ? Math.round(s.data.cost * 1350) + '원' : '$' + s.data.cost.toFixed(4)}</span></div>
            </div>
        `).join('');
    }

    // ---------- 설정 ----------
    function bindSettings() {
        document.getElementById('provider-select').addEventListener('change', async (e) => {
            const idx = parseInt(e.target.value);
            const providers = getProviders();
            if (providers[idx]) {
                config.baseURL = providers[idx].baseURL;
                config.modelName = providers[idx].defaultModel || providers[idx].models[0];
                await window.electronAPI.saveConfig({
                    baseURL: config.baseURL,
                    modelName: config.modelName
                });
                refreshSettings();
            }
        });
        document.getElementById('model-select').addEventListener('change', async (e) => {
            config.modelName = e.target.value;
            await window.electronAPI.saveConfig({ modelName: config.modelName });
        });
        document.getElementById('save-key-btn').addEventListener('click', async () => {
            const key = document.getElementById('api-key-input').value.trim();
            if (key) {
                config.apiKey = key;
                await window.electronAPI.saveConfig({ apiKey: key });
                document.getElementById('api-key-input').value = '';
                const btn = document.getElementById('save-key-btn');
                btn.textContent = t('saved');
                setTimeout(() => btn.textContent = t('save'), 1000);
            }
        });
        document.getElementById('lang-select').addEventListener('change', async (e) => {
            lang = e.target.value;
            config.uiLanguage = lang;
            await window.electronAPI.saveConfig({ uiLanguage: lang });
            applyI18n();
            refreshUsage();
        });
    }

    // 기본 프로바이더 목록 (config에 없을 때 폴백)
    function getProviders() {
        return [
            {
                name: 'Z.ai Coding Plan',
                baseURL: 'https://api.z.ai/api/coding/paas/v4',
                models: [
                    'glm-5.2', 'glm-5.1', 'glm-5-turbo', 'glm-5',
                    'glm-4.7', 'glm-4.7-flash', 'glm-4.7-flashx'
                ],
                defaultModel: 'glm-4.7'
            },
            {
                name: 'Z.ai Standard',
                baseURL: 'https://api.z.ai/api/paas/v4',
                models: [
                    'glm-5.2', 'glm-5.1', 'glm-5-turbo', 'glm-5',
                    'glm-4.7', 'glm-4.7-flash', 'glm-4.7-flashx'
                ],
                defaultModel: 'glm-4.7'
            },
            {
                name: 'OpenAI',
                baseURL: 'https://api.openai.com/v1',
                models: ['gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'o4-mini', 'gpt-4.1'],
                defaultModel: 'gpt-5'
            },
            {
                name: 'Anthropic (Claude)',
                baseURL: 'https://api.anthropic.com/v1',
                models: ['claude-opus-4-1', 'claude-sonnet-4-5', 'claude-haiku-4-5'],
                defaultModel: 'claude-sonnet-4-5'
            },
            {
                name: 'Google Gemini',
                baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
                models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
                defaultModel: 'gemini-2.5-flash'
            },
            {
                name: 'DeepSeek',
                baseURL: 'https://api.deepseek.com/v1',
                models: ['deepseek-chat', 'deepseek-reasoner'],
                defaultModel: 'deepseek-chat'
            },
            {
                name: 'Ollama (Local)',
                baseURL: 'http://localhost:11434/v1',
                models: ['llama3.3', 'qwen3', 'gpt-oss', 'deepseek-r1'],
                defaultModel: 'llama3.3'
            }
        ];
    }

    function refreshSettings() {
        if (!config) return;
        const providers = getProviders();
        const providerSel = document.getElementById('provider-select');
        providerSel.innerHTML = providers.map((p, i) =>
            `<option value="${i}" ${config.baseURL === p.baseURL ? 'selected' : ''}>${p.name}</option>`
        ).join('');

        // 현재 프로바이더의 모델 목록
        const current = providers.find(p => p.baseURL === config.baseURL) || providers[0];
        const modelSel = document.getElementById('model-select');
        const models = current ? current.models : [config.modelName];
        modelSel.innerHTML = models.map(m =>
            `<option value="${m}" ${config.modelName === m ? 'selected' : ''}>${m}</option>`
        ).join('');

        // API 키 상태
        const keyInput = document.getElementById('api-key-input');
        keyInput.placeholder = config.apiKey ? '••••••••(저장됨)' : 'sk-...';

        // 언어
        document.getElementById('lang-select').value = lang;
    }

    // ---------- 동기화 (stub) ----------
    function bindSync() {
        document.getElementById('export-btn').addEventListener('click', () => {
            alert(t('syncNote'));
        });
        document.getElementById('import-btn').addEventListener('click', () => {
            alert(t('syncNote'));
        });
    }

    // ---------- 에이전트 ----------
    let selectedAgentForDetail = null;  // 상세 화면에 표시 중인 에이전트

    function refreshAgents() {
        const list = document.getElementById('agent-list');
        if (!list) return;
        list.innerHTML = '';

        // 상세 화면이 켜져 있으면 상세 화면 표시
        if (selectedAgentForDetail) {
            renderAgentDetail(list, selectedAgentForDetail);
            return;
        }

        // 에이전트 목록
        const header = document.createElement('div');
        header.style.cssText = 'font-size:11px;color:var(--text-secondary);margin-bottom:6px;';
        header.textContent = lang === 'ko' ? '에이전트를 선택하면 설정이 나와요.' : 'Tap an agent to see its settings.';
        list.appendChild(header);

        for (const agent of agents) {
            const card = document.createElement('div');
            card.className = 'agent-card' + (activeAgent && agent.id === activeAgent.id ? ' active' : '');
            const name = (lang === 'ko' ? agent.name : agent.nameEn) || agent.name;
            const toolCount = (agent.tools || []).length;
            const apiKeyCount = agent.apiKeys ? Object.keys(agent.apiKeys).length : 0;
            card.innerHTML = `
                <div style="display:flex;align-items:center;gap:6px;">
                    <span style="font-size:16px;">${agent.icon || ''}</span>
                    <span class="agent-name" style="flex:1;">${name}</span>
                    ${activeAgent && agent.id === activeAgent.id
                        ? '<span style="font-size:9px;color:var(--accent);">● 활성</span>'
                        : ''}
                </div>
                <div style="font-size:10px;color:var(--text-tertiary);margin-top:3px;display:flex;gap:8px;">
                    ${toolCount > 0 ? `<span>도구 ${toolCount}개</span>` : ''}
                    ${apiKeyCount > 0 ? `<span>API ${apiKeyCount}개</span>` : ''}
                </div>
            `;
            card.addEventListener('click', () => {
                selectedAgentForDetail = agent;
                refreshAgents();
            });
            list.appendChild(card);
        }
    }

    // 에이전트 상세 화면: 도구 + API 키 등록 + MCP 등록 + 활성화 버튼
    function renderAgentDetail(container, agent) {
        const name = (lang === 'ko' ? agent.name : agent.nameEn) || agent.name;
        const isActive = activeAgent && agent.id === activeAgent.id;

        container.innerHTML = `
            <!-- 상단: 뒤로 + 에이전트 이름 -->
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:10px;">
                <button id="agent-back-top" style="background:var(--bg-input);border:1px solid var(--border);border-radius:6px;color:var(--text-secondary);padding:4px 8px;font-size:12px;cursor:pointer;font-family:inherit;">←</button>
                <span style="font-size:16px;flex:1;">${agent.icon || ''} ${name}</span>
                ${isActive ? '<span style="font-size:9px;color:var(--accent);">● ' + (lang === 'ko' ? '활성' : 'Active') + '</span>' : ''}
            </div>

            <!-- 활성화 버튼 -->
            <button id="agent-activate-btn" class="settings-btn"
                style="width:100%;margin-bottom:12px;${isActive ? 'background:linear-gradient(135deg,var(--accent),var(--accent-dim));color:#06180a;border-color:var(--border-accent);' : ''}">
                ${isActive ? (lang === 'ko' ? '✓ 활성 에이전트' : '✓ Active Agent') : (lang === 'ko' ? '이 에이전트 사용하기' : 'Use This Agent')}
            </button>

            <!-- 도구 현황 -->
            <div style="background:var(--bg-card);border-radius:8px;padding:8px;margin-bottom:10px;">
                <div style="font-size:11px;color:var(--accent);margin-bottom:4px;">
                    ${lang === 'ko' ? '도구 (Tools)' : 'Tools'}
                </div>
                ${(agent.tools && agent.tools.length > 0) ? agent.tools.map(tool => {
                    const labels = {
                        'web-search': '🔍 웹 검색 (DuckDuckGo, 무료)',
                        'crypto-price': '💰 코인 시세 (CoinGecko, 무료)',
                        'stock-price': '📊 주식 시세 (Alpha Vantage, 키 필요)',
                        'news-api': '📰 뉴스 검색 (GNews, 키 필요)',
                        'google-news': '📰 Google News RSS (무료)',
                        'hacker-news': '💻 Hacker News (무료)',
                        'wikipedia': '📚 위키백과 요약 (무료)',
                        'reddit': '🗨️ Reddit 커뮤니티 (무료)',
                        'arxiv': '📄 학술 논문 검색 (무료)',
                        'searxng': '🔎 SearXNG 메타검색 (무료)',
                        'naver-stock': '📈 네이버 주식 시세 (무료)',
                        'jina-reader': '🌐 웹페이지 읽기 (Jina Reader, 무료)'
                    };
                    return `<div style="font-size:11px;color:var(--text-secondary);padding:2px 0;">${labels[tool] || tool}</div>`;
                }).join('') : `<div style="font-size:11px;color:var(--text-tertiary);">${lang === 'ko' ? '이 에이전트는 도구를 사용하지 않습니다.' : 'No tools for this agent.'}</div>`}
            </div>

            <!-- API 키 등록 -->
            ${renderApiKeySection(agent)}

            <!-- MCP 서버 등록 -->
            <div style="background:var(--bg-card);border-radius:8px;padding:8px;margin-bottom:10px;">
                <div style="font-size:11px;color:var(--accent);margin-bottom:4px;">
                    ${lang === 'ko' ? 'MCP 서버 (고급)' : 'MCP Server (Advanced)'}
                </div>
                <div style="font-size:10px;color:var(--text-tertiary);margin-bottom:6px;">
                    ${lang === 'ko'
                        ? 'Model Context Protocol 서버를 연결하면 에이전트가 외부 도구에 접근할 수 있어요.'
                        : 'Connect an MCP server to give this agent access to external tools.'}
                </div>
                <input type="text" id="mcp-url-input" class="settings-row-input"
                       placeholder="http://localhost:3000/mcp"
                       style="width:100%;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);padding:5px 8px;font-size:11px;font-family:inherit;outline:none;margin-bottom:4px;">
                <div style="display:flex;gap:4px;">
                    <input type="text" id="mcp-name-input"
                           placeholder="${lang === 'ko' ? '이름 (선택)' : 'Name (optional)'}"
                           style="flex:1;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);padding:5px 8px;font-size:11px;font-family:inherit;outline:none;">
                    <button id="mcp-add-btn" class="settings-btn" style="padding:5px 8px;font-size:10px;">
                        ${lang === 'ko' ? '추가' : 'Add'}
                    </button>
                </div>
                <div id="mcp-list" style="margin-top:6px;"></div>
                <div style="font-size:10px;color:var(--text-tertiary);margin-top:4px;">
                    ${lang === 'ko' ? 'MCP가 뭐예요?' : 'What is MCP?'} →
                    <a href="https://modelcontextprotocol.io" target="_blank" style="color:var(--link);text-decoration:none;">modelcontextprotocol.io</a>
                </div>
            </div>

            <!-- 뒤로 -->
            <button id="agent-back-btn" class="settings-btn"
                style="width:100%;background:var(--bg-card);color:var(--text-secondary);border:1px solid var(--border-strong);">
                ← ${lang === 'ko' ? '목록으로' : 'Back to list'}
            </button>
        `;

        // 활성화 버튼
        const activateBtn = document.getElementById('agent-activate-btn');
        if (activateBtn) {
            activateBtn.addEventListener('click', () => {
                activateAgent(agent);
            });
        }
        // 뒤로 버튼 (하단)
        const backBtn = document.getElementById('agent-back-btn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                selectedAgentForDetail = null;
                refreshAgents();
            });
        }
        // 뒤로 버튼 (상단 ←)
        const backTop = document.getElementById('agent-back-top');
        if (backTop) {
            backTop.addEventListener('click', () => {
                selectedAgentForDetail = null;
                refreshAgents();
            });
        }
        // API 키 저장 버튼들
        container.querySelectorAll('.agent-key-save').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const keyName = e.target.dataset.key;
                const input = container.querySelector(`.agent-key-input[data-key="${keyName}"]`);
                if (input && input.value.trim()) {
                    agentApiKeys[keyName] = input.value.trim();
                    config.agentApiKeys = config.agentApiKeys || {};
                    config.agentApiKeys[keyName] = input.value.trim();
                    window.electronAPI.saveConfig({ agentApiKeys: config.agentApiKeys });
                    input.value = '';
                    input.placeholder = '••••(저장됨)';
                    btn.textContent = 'OK';
                    setTimeout(() => btn.textContent = lang === 'ko' ? '저장' : 'Save', 1000);
                }
            });
        });
        // MCP 추가 버튼
        const mcpAddBtn = document.getElementById('mcp-add-btn');
        if (mcpAddBtn) {
            mcpAddBtn.addEventListener('click', () => addMcpServer(agent));
            // Enter 키로도 추가
            const mcpUrlInput = document.getElementById('mcp-url-input');
            if (mcpUrlInput) {
                mcpUrlInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') addMcpServer(agent);
                });
            }
        }
        renderMcpList(agent);
    }

    // API 키 등록 영역 HTML 생성
    function renderApiKeySection(agent) {
        if (!agent.apiKeys || Object.keys(agent.apiKeys).length === 0) return '';
        let html = '<div style="background:var(--bg-card);border-radius:8px;padding:8px;margin-bottom:10px;">';
        html += `<div style="font-size:11px;color:var(--accent);margin-bottom:6px;">${lang === 'ko' ? 'API 키 등록' : 'API Keys'}</div>`;
        for (const [keyName, keyInfo] of Object.entries(agent.apiKeys)) {
            const saved = agentApiKeys[keyName] ? '••••(저장됨)' : '';
            html += `
                <div style="margin-bottom:8px;">
                    <div style="font-size:11px;color:var(--text-secondary);margin-bottom:2px;">${keyInfo.label}</div>
                    <div style="display:flex;gap:4px;">
                        <input type="password" class="agent-key-input" data-key="${keyName}"
                               placeholder="${saved || '키 입력'}"
                               style="flex:1;background:var(--bg-input);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);padding:5px 8px;font-size:11px;font-family:inherit;outline:none;">
                        <button class="agent-key-save" data-key="${keyName}"
                                style="background:linear-gradient(135deg,var(--accent),var(--accent-dim));color:#06180a;border:none;border-radius:6px;padding:5px 8px;font-size:10px;cursor:pointer;font-family:inherit;">
                            ${lang === 'ko' ? '저장' : 'Save'}
                        </button>
                    </div>
                    <div style="font-size:10px;color:var(--text-tertiary);margin-top:2px;">${keyInfo.hint}</div>
                    <a href="${keyInfo.url}" target="_blank" style="font-size:10px;color:var(--link);text-decoration:none;display:inline-block;margin-top:2px;">
                        ${lang === 'ko' ? '키 발급받기 →' : 'Get API key →'}
                    </a>
                </div>
            `;
        }
        html += '</div>';
        return html;
    }

    // MCP 서버 추가
    function addMcpServer(agent) {
        const urlInput = document.getElementById('mcp-url-input');
        const nameInput = document.getElementById('mcp-name-input');
        if (!urlInput || !urlInput.value.trim()) return;
        const server = {
            url: urlInput.value.trim(),
            name: (nameInput && nameInput.value.trim()) || urlInput.value.trim()
        };
        // 에이전트별 MCP 목록을 config에 저장
        const mcpKey = 'mcp_' + agent.id;
        config[mcpKey] = config[mcpKey] || [];
        config[mcpKey].push(server);
        window.electronAPI.saveConfig({ [mcpKey]: config[mcpKey] });
        urlInput.value = '';
        if (nameInput) nameInput.value = '';
        renderMcpList(agent);
    }

    // MCP 서버 목록 표시
    function renderMcpList(agent) {
        const list = document.getElementById('mcp-list');
        if (!list) return;
        const mcpKey = 'mcp_' + agent.id;
        const servers = config[mcpKey] || [];
        if (servers.length === 0) {
            list.innerHTML = `<div style="font-size:10px;color:var(--text-tertiary);">${lang === 'ko' ? '등록된 MCP 서버가 없습니다.' : 'No MCP servers registered.'}</div>`;
            return;
        }
        list.innerHTML = servers.map((s, i) => `
            <div style="display:flex;align-items:center;gap:4px;padding:3px 0;">
                <span style="font-size:10px;color:var(--text-secondary);flex:1;">${s.name}</span>
                <span style="font-size:9px;color:var(--text-tertiary);">${s.url}</span>
                <button class="mcp-remove" data-idx="${i}" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:12px;">×</button>
            </div>
        `).join('');
        list.querySelectorAll('.mcp-remove').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const idx = parseInt(e.target.dataset.idx);
                config[mcpKey].splice(idx, 1);
                window.electronAPI.saveConfig({ [mcpKey]: config[mcpKey] });
                renderMcpList(agent);
            });
        });
    }

    // 에이전트 활성화 (대화 시작)
    function activateAgent(agent) {
        activeAgent = agent;
        messages = [];
        config.activeAgentId = agent.id;
        window.electronAPI.saveConfig({ activeAgentId: agent.id });
        selectedAgentForDetail = null;
        updateAgentIndicator();
        // 마스코트 이미지를 해당 에이전트 캐릭터로 교체
        if (agent.image && window.electronAPI && window.electronAPI.setMascotImage) {
            window.electronAPI.setMascotImage(agent.image);
        }
        // 채팅 로그 초기화
        const log = document.getElementById('chat-log');
        if (log) {
            const name = (lang === 'ko' ? agent.name : agent.nameEn) || agent.name;
            log.innerHTML = `<div class="chat-msg system">${agent.icon || ''} ${name} ${lang === 'ko' ? '에이전트가 활성화됐어요.' : 'agent activated.'}</div>`;
        }
        switchTab('agents');
    }

    function updateAgentIndicator() {
        const title = document.getElementById('panel-title');
        if (title && activeAgent) {
            const name = (lang === 'ko' ? activeAgent.name : activeAgent.nameEn) || activeAgent.name;
            title.textContent = (activeAgent.icon || '') + ' ' + name;
        }
    }

    // ---------- 닫기 ----------
    function bindClose() {
        document.getElementById('close-btn').addEventListener('click', () => {
            if (window.electronAPI && window.electronAPI.closeChatBubble) {
                window.electronAPI.closeChatBubble();
            }
        });
    }

    // ---------- 패널 헤더 드래그 (꾹 누르고 이동) ----------
    function bindHeaderDrag() {
        const header = document.querySelector('.panel-header');
        if (!header) return;
        // 닫기 버튼은 드래그에서 제외
        const closeBtn = document.getElementById('close-btn');
        if (closeBtn) closeBtn.style.pointerEvents = 'auto';

        const DRAG_THRESHOLD_PX = 4;
        const HOLD_DELAY_MS = 100;
        let downX = 0, downY = 0, winX = 0, winY = 0;
        let isDown = false, isDragging = false, dragReady = false, boundsReady = false;
        let holdTimer = null;

        header.addEventListener('pointerdown', (e) => {
            // 닫기 버튼 클릭은 무시
            if (e.target.id === 'close-btn' || e.target.closest('#close-btn')) return;
            isDown = true;
            isDragging = false;
            dragReady = false;
            boundsReady = false;
            downX = e.screenX;
            downY = e.screenY;
            header.setPointerCapture(e.pointerId);
            // 홀드 딜레이 후 드래그 활성화
            holdTimer = setTimeout(() => { dragReady = true; }, HOLD_DELAY_MS);
            // 패널 창 위치 가져오기
            if (window.electronAPI && window.electronAPI.getPanelBounds) {
                window.electronAPI.getPanelBounds().then(b => {
                    winX = b.x; winY = b.y;
                    boundsReady = true;
                }).catch(() => {});
            }
        });

        header.addEventListener('pointermove', (e) => {
            if (!isDown) return;
            const dx = e.screenX - downX;
            const dy = e.screenY - downY;
            if (!isDragging && dragReady && (Math.abs(dx) > DRAG_THRESHOLD_PX || Math.abs(dy) > DRAG_THRESHOLD_PX)) {
                isDragging = true;
                document.body.style.cursor = 'grabbing';
            }
            if (isDragging && boundsReady && window.electronAPI && window.electronAPI.setPanelPosition) {
                window.electronAPI.setPanelPosition(Math.round(winX + dx), Math.round(winY + dy));
            }
        });

        function endDrag() {
            if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
            document.body.style.cursor = '';
            isDown = false;
            isDragging = false;
            dragReady = false;
        }
        header.addEventListener('pointerup', endDrag);
        header.addEventListener('pointercancel', endDrag);
    }

    // ---------- 시작 ----------
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
