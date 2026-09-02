/**
 * ModelAdapter Strategy Pattern
 * Unified interface for Live2D, Image, and Null rendering modes.
 * desktop-pet-system only holds currentAdapter and calls these methods.
 */

// ========== Base Adapter ==========

class ModelAdapter {
    constructor(config) {
        this.config = config;
    }
    async load(container) { }
    setExpression(name) { }
    revertExpression() { }
    playMotion(group, index) { }
    stopMotion() { }
    updateParams(trackX, trackY) { }
    resize(width, height) { }
    destroy() { }
    getType() { return 'none'; }
}

// ========== Image Adapter ==========

class ImageAdapter extends ModelAdapter {
    constructor(config) {
        super(config);
        this.imgElement = null;
        // Folder mode pools
        this.idleImages = [];
        this.talkingImages = [];
        this.emotionImages = {};  // {emotionName: [filenames]}
        // State
        this.isTalking = false;
        this.currentEmotion = null;
        this._folderMode = false;
    }

    async load(container) {
        const canvas = document.getElementById('live2d-canvas');
        if (canvas) canvas.style.display = 'none';
        const placeholder = document.getElementById('placeholder');
        if (placeholder) placeholder.style.display = 'none';

        this.imgElement = document.getElementById('static-image');
        if (!this.imgElement) return;

        this._folderMode = !!(this.config.imageFolderPath && this.config.imageFiles);

        if (this._folderMode) {
            this._buildPools();
            this._applyCropStyle();
            this._updateDisplay();
        } else {
            // Legacy single-image mode
            this.imgElement.src = this.config.staticImagePath || '';
            // 플렉스 컨테이너 안에서 자연스럽게 맞춰지도록 absolute 강제 해제.
            // CSS의 max-width/max-height:100% + object-fit:contain이 이미지가
            // 컨테이너를 넘치지 않게 하고 비율을 유지함.
            this.imgElement.style.position = 'static';
            this.imgElement.style.bottom = '';
            this.imgElement.style.left = '';
            this.imgElement.style.transform = '';
        }

        this.imgElement.style.display = 'block';

        // Listen for talking state changes
        if (window.electronAPI && window.electronAPI.onTalkingStateChanged) {
            window.electronAPI.onTalkingStateChanged((isTalking) => {
                this.isTalking = isTalking;
                if (!this.currentEmotion) {
                    this._updateDisplay();
                }
            });
        }
    }

    _buildPools() {
        const files = this.config.imageFiles || [];
        this.idleImages = [];
        this.talkingImages = [];
        this.emotionImages = {};

        for (const f of files) {
            if (f.idle) this.idleImages.push(f.file);
            if (f.talking) this.talkingImages.push(f.file);
            if (f.emotionName) {
                if (!this.emotionImages[f.emotionName]) {
                    this.emotionImages[f.emotionName] = [];
                }
                this.emotionImages[f.emotionName].push(f.file);
            }
        }
    }

    _updateDisplay() {
        if (!this._folderMode) return;
        // Priority: emotion > talking > idle
        if (this.currentEmotion && this.emotionImages[this.currentEmotion]) {
            this._showRandom(this.emotionImages[this.currentEmotion]);
        } else if (this.isTalking && this.talkingImages.length > 0) {
            this._showRandom(this.talkingImages);
        } else if (this.idleImages.length > 0) {
            this._showRandom(this.idleImages);
        }
    }

    _showRandom(pool) {
        if (!pool || pool.length === 0 || !this.imgElement) return;
        const file = pool[Math.floor(Math.random() * pool.length)];
        const folderPath = this.config.imageFolderPath.replace(/\\/g, '/');
        this.imgElement.src = 'file:///' + folderPath + '/' + encodeURIComponent(file);
    }

    _applyCropStyle() {
        if (!this.imgElement) return;
        const scale = this.config.imageCropScale || 1.0;
        this.imgElement.style.position = 'absolute';
        this.imgElement.style.top = '0';
        this.imgElement.style.left = '0';
        this.imgElement.style.width = '100%';
        this.imgElement.style.height = 'auto';
        this.imgElement.style.transformOrigin = 'top center';
        this.imgElement.style.transform = `scale(${scale})`;
    }

    setExpression(name) {
        if (this._folderMode) {
            this.currentEmotion = name;
            this._updateDisplay();
        } else {
            // Legacy GIF expression switching
            const gifMap = this.config.gifExpressions || {};
            if (gifMap[name] && this.imgElement) {
                this.imgElement.src = gifMap[name];
            }
        }
    }

    revertExpression() {
        if (this._folderMode) {
            this.currentEmotion = null;
            this._updateDisplay();
        } else if (this.imgElement && this.config.staticImagePath) {
            this.imgElement.src = this.config.staticImagePath;
        }
    }

    updateParams(trackX, trackY) {
        // No-op for image mode
    }

    resize(width, height) {
        // Image auto-scales via CSS
    }

    destroy() {
        if (this.imgElement) {
            this.imgElement.src = '';
            this.imgElement.style.display = 'none';
        }
    }

    getType() { return 'image'; }
}

// ========== Null Adapter ==========

class NullAdapter extends ModelAdapter {
    async load(container) {
        const canvas = document.getElementById('live2d-canvas');
        if (canvas) canvas.style.display = 'none';
        const img = document.getElementById('static-image');
        if (img) img.style.display = 'none';

        let placeholder = document.getElementById('placeholder');
        if (!placeholder) {
            placeholder = document.createElement('img');
            placeholder.id = 'placeholder';
            placeholder.style.maxWidth = '80%';
            placeholder.style.maxHeight = '80%';
            placeholder.style.objectFit = 'contain';
            container.appendChild(placeholder);
        }
        placeholder.src = 'assets/placeholder.svg';
        placeholder.style.display = 'block';
    }

    destroy() {
        const placeholder = document.getElementById('placeholder');
        if (placeholder) placeholder.style.display = 'none';
    }

    getType() { return 'none'; }
}

// ========== Factory ==========

function createModelAdapter(modelConfig) {
    switch (modelConfig.type) {
        case 'image':  return new ImageAdapter(modelConfig);
        default:       return new NullAdapter(modelConfig);
    }
}

// Export for browser
if (typeof window !== 'undefined') {
    window.ModelAdapter = ModelAdapter;
    window.ImageAdapter = ImageAdapter;
    window.NullAdapter = NullAdapter;
    window.createModelAdapter = createModelAdapter;
}
