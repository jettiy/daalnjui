/**
 * Window Manager — extracted from main.js
 * Handles settings window, pet window, chat bubble, and window control IPC handlers.
 */

// Content Security Policy. Restricted connect-src to https (and localhost for
// local LLMs like Ollama) instead of the wildcard, to reduce exfiltration risk
// if the renderer were ever compromised. img-src needs file: for mascot PNGs.
const CSP = "default-src 'self' 'unsafe-inline' data: blob:; " +
    "connect-src https: http://localhost http://127.0.0.1 data: blob:; " +
    "img-src 'self' data: file: blob: https:; " +
    "media-src 'self' data: blob:; font-src 'self' data:";

function applyCSP(win) {
    win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
        callback({
            responseHeaders: {
                ...details.responseHeaders,
                'Content-Security-Policy': [CSP]
            }
        });
    });
}

function registerWindowHandlers(ctx, ipcMain, deps) {
    // deps: { BrowserWindow, path, screen, updateTrayMenu, basePath }

    function createSettingsWindow() {
        ctx.settingsWindow = new deps.BrowserWindow({
            width: 480,
            height: 600,
            frame: true,
            resizable: false,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                preload: deps.path.join(deps.basePath, 'preload.js')
            }
        });
        ctx.settingsWindow.loadFile(deps.path.join(deps.basePath, 'index.html'));
        ctx.settingsWindow.on('close', (e) => {
            if (!ctx.isQuitting) {
                e.preventDefault();
                ctx.settingsWindow.hide();
                return;
            }
        });
        ctx.settingsWindow.on('closed', () => { ctx.settingsWindow = null; });
        applyCSP(ctx.settingsWindow);
    }

    // ========== Pet Window ==========

    ipcMain.handle('create-pet-window', async (event, data) => {
        return createPetWindow(ctx, deps, data);
    });

    ipcMain.handle('close-pet-window', async () => {
        try {
            if (ctx.petWindow && !ctx.petWindow.isDestroyed()) ctx.petWindow.close();
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('update-pet-character', async (event, data) => {
        try {
            if (data) ctx.characterData = { ...ctx.characterData, ...data };
            if (ctx.petWindow && !ctx.petWindow.isDestroyed()) {
                ctx.petWindow.webContents.send('character-update', ctx.characterData);
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-character-data', async () => {
        return ctx.characterData;
    });

    // ========== Window Control ==========

    ipcMain.handle('set-window-size', async (event, width, height) => {
        try {
            if (ctx.petWindow && !ctx.petWindow.isDestroyed()) ctx.petWindow.setSize(width, height);
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('set-window-position', async (event, x, y, w, h) => {
        try {
            if (ctx.petWindow && !ctx.petWindow.isDestroyed()) {
                if (w && h) {
                    ctx.petWindow.setBounds({ x, y, width: w, height: h });
                } else {
                    ctx.petWindow.setPosition(x, y);
                }
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('get-window-bounds', async () => {
        if (ctx.petWindow && !ctx.petWindow.isDestroyed()) return ctx.petWindow.getBounds();
        return { x: 0, y: 0, width: 200, height: 200 };
    });

    ipcMain.handle('get-window-position', async () => {
        if (ctx.petWindow && !ctx.petWindow.isDestroyed()) {
            const pos = ctx.petWindow.getPosition();
            return { x: pos[0], y: pos[1] };
        }
        return { x: 0, y: 0 };
    });

    // ========== Panel (말풍선 = 6개 탭 UI) ==========

    const PANEL_WIDTH = 360;
    const PANEL_HEIGHT = 460;

    // 도코몬 클릭 시 패널 토글
    ipcMain.handle('toggle-panel', async () => {
        try {
            if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) {
                ctx.chatBubbleWindow.close();
                return { success: true, action: 'closed' };
            }
            return await showPanel(ctx, deps);
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // 레거시 호환: show-pet-chat은 이제 패널을 엶
    ipcMain.handle('show-pet-chat', async () => {
        return await showPanel(ctx, deps);
    });

    ipcMain.handle('close-chat-bubble', async () => {
        try {
            if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) ctx.chatBubbleWindow.close();
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    ipcMain.handle('resize-chat-bubble', async (event, width, height) => {
        try {
            if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed() && ctx.petWindow && !ctx.petWindow.isDestroyed()) {
                positionPanelNextToPet(ctx, width, height);
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // 패널 창 위치 조회 (헤더 드래그용)
    ipcMain.handle('get-panel-bounds', async () => {
        if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) {
            return ctx.chatBubbleWindow.getBounds();
        }
        return { x: 0, y: 0, width: 360, height: 460 };
    });

    // 패널 창 위치 이동 (헤더 드래그용)
    ipcMain.handle('set-panel-position', async (event, x, y) => {
        try {
            if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) {
                const bounds = ctx.chatBubbleWindow.getBounds();
                ctx.chatBubbleWindow.setBounds({ x, y, width: bounds.width, height: bounds.height });
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    // 마스코트 이미지 교체 (에이전트 전환 시 해당 캐릭터 표시)
    ipcMain.handle('set-mascot-image', async (event, imagePath) => {
        try {
            if (ctx.petWindow && !ctx.petWindow.isDestroyed()) {
                // 상대경로(assets/...)를 절대경로로 변환하여 renderer에 전달
                let absPath = imagePath;
                if (imagePath && !deps.path.isAbsolute(imagePath)) {
                    absPath = deps.path.join(deps.basePath, imagePath);
                }
                ctx.petWindow.webContents.send('mascot-image-changed', absPath);
            }
            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    });

    return { createSettingsWindow };
}

// Create the pet (mascot) window. Called both from the IPC handler and
// directly at startup (Rocky-style: mascot always visible on launch).
function createPetWindow(ctx, deps, data) {
    try {
        if (ctx.petWindow && !ctx.petWindow.isDestroyed()) {
            ctx.petWindow.focus();
            return { success: true, message: 'already open' };
        }
        if (data) ctx.characterData = { ...ctx.characterData, ...data };

        ctx.petWindow = new deps.BrowserWindow({
            width: 320, height: 520,
            frame: false, transparent: true, alwaysOnTop: true,
            resizable: true, minimizable: false, maximizable: false,
            fullscreenable: false, skipTaskbar: true,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                preload: deps.path.join(deps.basePath, 'preload.js')
            }
        });
        ctx.petWindow.setAlwaysOnTop(true, 'screen-saver');
        ctx.petWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        ctx.petWindow.loadFile(deps.path.join(deps.basePath, 'desktop-pet.html'));
        applyCSP(ctx.petWindow);

        const { screen } = require('electron');
        const primaryDisplay = screen.getPrimaryDisplay();
        const { width, height } = primaryDisplay.workAreaSize;
        // 우측 하단 구석: 마스코트+입력창+말풍선을 모두 담는 세로 창
        const petW = 320, petH = 520;
        ctx.petWindow.setPosition(width - petW + 30, height - petH + 30);

        ctx.petWindow.on('closed', () => {
            ctx.petWindow = null;
            if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) ctx.chatBubbleWindow.close();
            if (deps.updateTrayMenu) deps.updateTrayMenu();
        });

        if (deps.updateTrayMenu) deps.updateTrayMenu();
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
}

// 패널(6개 탭 UI)을 도코몬 옆에 표시. 도코몬이 화면 오른쪽에 가까우면
// 패널을 왼쪽에, 왼쪽에 가까우면 오른쪽에 배치.
const PANEL_WIDTH = 360;
const PANEL_HEIGHT = 520;

async function showPanel(ctx, deps) {
    try {
        if (!ctx.petWindow || ctx.petWindow.isDestroyed()) return { success: false, error: 'no pet window' };
        // 이미 열려 있으면 닫기
        if (ctx.chatBubbleWindow && !ctx.chatBubbleWindow.isDestroyed()) {
            ctx.chatBubbleWindow.close();
            ctx.chatBubbleWindow = null;
        }

        ctx.chatBubbleWindow = new deps.BrowserWindow({
            width: PANEL_WIDTH,
            height: PANEL_HEIGHT,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            alwaysOnTop: true,
            resizable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            skipTaskbar: true,
            focusable: true,
            show: false,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true,
                preload: deps.path.join(deps.basePath, 'preload.js')
            }
        });
        ctx.chatBubbleWindow.setAlwaysOnTop(true, 'screen-saver');
        ctx.chatBubbleWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
        await ctx.chatBubbleWindow.loadFile(deps.path.join(deps.basePath, 'pet-chat-bubble.html'));
        applyCSP(ctx.chatBubbleWindow);

        positionPanelNextToPet(ctx, PANEL_WIDTH, PANEL_HEIGHT);
        ctx.chatBubbleWindow.showInactive();
        ctx.chatBubbleWindow.on('closed', () => { ctx.chatBubbleWindow = null; });
        return { success: true, action: 'opened' };
    } catch (error) {
        return { success: false, error: error.message };
    }
}

// 패널을 도코몬 창 옆에 배치. 오른쪽 공간이 부족하면 왼쪽으로.
function positionPanelNextToPet(ctx, width, height) {
    if (!ctx.chatBubbleWindow || ctx.chatBubbleWindow.isDestroyed()) return;
    if (!ctx.petWindow || ctx.petWindow.isDestroyed()) return;
    const petBounds = ctx.petWindow.getBounds();
    const { screen } = require('electron');
    const display = screen.getPrimaryDisplay();
    const workArea = display.workArea;
    const gap = 8;

    let x = petBounds.x + petBounds.width + gap;
    // 오른쪽 공간 부족 시 왼쪽으로
    if (x + width > workArea.x + workArea.width) {
        x = petBounds.x - width - gap;
    }
    // 세로: 도코몬 상단에 맞춤, 화면 밖이면 조정
    let y = petBounds.y;
    if (y + height > workArea.y + workArea.height) {
        y = workArea.y + workArea.height - height;
    }
    if (y < workArea.y) y = workArea.y;

    ctx.chatBubbleWindow.setBounds({ x: Math.round(x), y: Math.round(y), width, height });
}

module.exports = { registerWindowHandlers, createPetWindow, showPanel };
