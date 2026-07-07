/**
 * mascot-chat.js — 다앎쥐 마스코트 창 전용 인라인 채팅 컨트롤러
 *
 * desktop-pet.html 안에서 동작.
 * 노란 말풍선 + 인라인 입력창 + 대화 기록 관리.
 * 실제 LLM 호출은 chat.js의 streamChat()에 위임.
 */
(function () {
    'use strict';

    let config = {};
    let lang = 'ko';
    let agents = [];
    let activeAgent = null;
    let messages = [];          // 대화 기록
    let streaming = false;
    let abortController = null;

    const $ = (id) => document.getElementById(id);

    // ============================================================
    // 초기화
    // ============================================================
    async function init() {
        try {
            config = await window.electronAPI.loadConfig();
            lang = config.uiLanguage || 'ko';
        } catch (e) {
            lang = 'ko';
        }

        // 에이전트 로드
        try {
            const result = await window.electronAPI.loadAgents();
            if (result.success && result.agents) {
                agents = result.agents;
            }
            const savedId = config.activeAgentId || 'general';
            activeAgent = agents.find(a => a.id === savedId) || agents[0] || null;
        } catch (e) {
            activeAgent = null;
        }

        // 시작 시 활성 에이전트의 마스코트 이미지 적용
        if (activeAgent && activeAgent.image && window.electronAPI.setMascotImage) {
            window.electronAPI.setMascotImage(activeAgent.image);
        }

        bindUI();
    }

    // ============================================================
    // UI 바인딩
    // ============================================================
    function bindUI() {
        const input = $('inline-input');
        const sendBtn = $('inline-send');
        const stopBtn = $('inline-stop');
        const bubble = $('yellow-bubble');

        // 전송
        sendBtn.addEventListener('click', sendMessage);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
            }
        });

        // 정지
        stopBtn.addEventListener('click', () => {
            if (abortController) abortController.abort();
        });

        // 말풍선 클릭 → 닫기
        bubble.addEventListener('click', () => {
            bubble.classList.add('fading');
            setTimeout(() => {
                bubble.classList.remove('show', 'fading');
                bubble.textContent = '';
            }, 250);
        });

        // 대화 기록 버튼
        $('history-btn').addEventListener('click', toggleHistory);
        $('history-close').addEventListener('click', toggleHistory);

        // 설정 버튼 → 6탭 패널 열기
        $('settings-btn').addEventListener('click', () => {
            if (window.electronAPI && window.electronAPI.togglePanel) {
                window.electronAPI.togglePanel();
            }
        });
    }

    // ============================================================
    // 메시지 전송
    // ============================================================
    async function sendMessage() {
        const input = $('inline-input');
        const text = input.value.trim();
        if (!text || streaming) return;

        // API 키 확인
        if (!config.apiKey) {
            showBubble(lang === 'ko'
                ? '아직 API 키가 설정되지 않았어요. 설정 버튼을 눌러 키를 입력해주세요.'
                : 'API key not set yet. Please open Settings to add your key.');
            return;
        }

        input.value = '';
        messages.push({ role: 'user', content: text });

        // UI: 스트리밍 상태
        streaming = true;
        setStreamingUI(true);

        // 말풍선에 "생각 중" 표시
        showThinking();

        abortController = new AbortController();

        const fullText = await window.DaallnjuiChat.streamChat({
            config,
            agent: activeAgent,
            messages,
            lang,
            signal: abortController.signal,
            onToolStart: () => {
                if (activeAgent && activeAgent.tools && activeAgent.tools.length > 0) {
                    showBubble(lang === 'ko' ? '잠시만요, 검색해볼게요...' : 'Let me look that up...');
                }
            },
            onToken: (t) => {
                showBubble(t);
            },
            onDone: (full) => {
                if (full) {
                    messages.push({ role: 'assistant', content: full });
                    showBubble(full);
                    refreshHistory();
                }
            },
            onError: (msg) => {
                showBubble(msg);
            }
        });

        streaming = false;
        setStreamingUI(false);
        abortController = null;
    }

    // ============================================================
    // 말풍선 표시
    // ============================================================
    function showThinking() {
        const bubble = $('yellow-bubble');
        bubble.innerHTML = '<span class="dot-anim">' +
            (lang === 'ko' ? '생각하는 중' : 'Thinking') + '</span>';
        bubble.classList.add('show');
        bubble.classList.remove('fading');
    }

    function showBubble(text) {
        const bubble = $('yellow-bubble');
        bubble.textContent = text;
        bubble.classList.add('show');
        bubble.classList.remove('fading');
        // 말풍선이 최신 부분으로 스크롤
        bubble.scrollTop = bubble.scrollHeight;
    }

    function setStreamingUI(active) {
        $('inline-send').disabled = active;
        $('inline-input').disabled = active;
        $('inline-stop').classList.toggle('active', active);
    }

    // ============================================================
    // 대화 기록
    // ============================================================
    function toggleHistory() {
        const overlay = $('history-overlay');
        const isShow = overlay.classList.contains('show');
        if (isShow) {
            overlay.classList.remove('show');
        } else {
            refreshHistory();
            overlay.classList.add('show');
        }
    }

    function refreshHistory() {
        const list = $('history-list');
        if (messages.length === 0) {
            list.innerHTML = '<div class="hist-empty">' +
                (lang === 'ko' ? '아직 대화 기록이 없어요.' : 'No conversation yet.') + '</div>';
            return;
        }
        list.innerHTML = messages.map(m => {
            const cls = m.role === 'user' ? 'user' : 'assistant';
            // HTML 이스케이프
            const safe = m.content
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
            return '<div class="hist-msg ' + cls + '">' + safe + '</div>';
        }).join('');
        // 최신으로 스크롤
        list.scrollTop = list.scrollHeight;
    }

    // ============================================================
    // 시작
    // ============================================================
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
