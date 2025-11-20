import { App, Notice, Plugin, PluginSettingTab, Setting, setIcon, setTooltip } from 'obsidian';

interface ReadableSettingsPluginSettings {
	fontSize: number;
	lineLength: number; // stored in pixels
	zoom: number; // 100 = 100%, stored as percentage
	fontSizeMin: number;
	fontSizeMax: number;
	zoomMin: number;
	zoomMax: number;
	lineLengthMin: number;
}

const DEFAULT_SETTINGS: ReadableSettingsPluginSettings = {
	fontSize: 16,
	lineLength: 700, // Obsidian's default line width
	zoom: 100,
	fontSizeMin: 12,
	fontSizeMax: 24,
	zoomMin: 50,
	zoomMax: 200,
	lineLengthMin: 300 // Minimum line width in pixels
}

// Constants
const ZOOM_STEP = 5;
const POPOVER_CLICK_DELAY = 10;
const EDITOR_SAFE_WIDTH_RATIO = 0.98;
const FALLBACK_LINE_LENGTH = 1000;
const MIN_SAFE_WIDTH = 400;
const SLIDER_MIN_RANGE_RATIO = 0.6;

export default class ReadableSettingsPlugin extends Plugin {
	settings!: ReadableSettingsPluginSettings;
	statusBarItem!: HTMLElement;
	popoverEl: HTMLElement | null = null;

	// 팝오버 이벤트 리스너를 저장할 멤버 변수
	private popoverCloseHandler: ((e: MouseEvent) => void) | null = null;
	private popoverEscapeHandler: ((e: KeyboardEvent) => void) | null = null;
	private resizeObserver: ResizeObserver | null = null;

	async onload() {
		await this.loadSettings();

		// Add status bar item
		this.statusBarItem = this.addStatusBarItem();
		this.updateStatusBar();

		// Click handler for status bar
		this.statusBarItem.addEventListener('click', (e) => {
			this.togglePopover(e);
		});

		// Apply settings on load
		this.applySettings();

		// Setup ResizeObserver for dynamic editor width tracking
		this.setupResizeObserver();

		// Add settings tab
		this.addSettingTab(new ReadableSettingsSettingTab(this.app, this));

		// Add commands for keyboard shortcuts
		this.addCommand({
			id: 'zoom-in',
			name: 'Zoom in',
			callback: () => {
				this.zoomIn();
			}
		});

		this.addCommand({
			id: 'zoom-out',
			name: 'Zoom out',
			callback: () => {
				this.zoomOut();
			}
		});
	}

	onunload() {
		// Remove CSS variables when plugin is disabled
		document.body.style.removeProperty('--font-text-size');
		document.body.style.removeProperty('--file-line-width');

		// 플러그인 언로드 시 이벤트 리스너 정리
		this.cleanupPopoverListeners();

		// ResizeObserver 정리
		if (this.resizeObserver) {
			this.resizeObserver.disconnect();
			this.resizeObserver = null;
		}
	}

	// ============================================================
	// Utility Methods
	// ============================================================

	/**
	 * Creates a debounced function that delays invoking func until after wait milliseconds
	 * @param func The function to debounce
	 * @param wait The number of milliseconds to delay
	 * @returns Debounced function
	 */
	private debounce<T extends (...args: unknown[]) => unknown>(
		func: T,
		wait: number
	): (...args: Parameters<T>) => void {
		let timeout: ReturnType<typeof setTimeout>;
		return (...args: Parameters<T>) => {
			clearTimeout(timeout);
			timeout = setTimeout(() => func.apply(this, args), wait);
		};
	}

	/**
	 * Sets up ResizeObserver to monitor editor width changes
	 * Only creates a new observer if one doesn't already exist
	 */
	private setupResizeObserver(): void {
		if (this.resizeObserver) {
			return; // Observer already exists
		}

		const editorContainer = document.querySelector('.workspace-leaf.mod-active .cm-scroller') as HTMLElement;
		if (editorContainer) {
			this.resizeObserver = new ResizeObserver(
				this.debounce(() => {
					this.applySettings();
					if (this.popoverEl) {
						// Close popover when editor resizes to avoid stale values
						this.closePopover();
					}
				}, 150)
			);
			this.resizeObserver.observe(editorContainer);
		}
	}

	// ============================================================
	// 1. 기본 변환 메서드 (Base ↔ Actual)
	// ============================================================

	/**
	 * Applies zoom to convert base value to actual value
	 * @param baseValue Base value without zoom
	 * @returns Actual value with zoom applied
	 */
	applyZoomToValue(baseValue: number): number {
		return Math.round(baseValue * (this.settings.zoom / 100));
	}

	/**
	 * Removes zoom to convert actual value to base value
	 * @param actualValue Actual value with zoom applied
	 * @returns Base value without zoom
	 */
	removeZoomFromValue(actualValue: number): number {
		return Math.floor(actualValue / (this.settings.zoom / 100));
	}

	// ============================================================
	// 2. Actual 값 계산 메서드
	// ============================================================

	/**
	 * Gets the actual font size with zoom applied
	 * @returns Font size in pixels
	 */
	getActualFontSize(): number {
		return this.applyZoomToValue(this.settings.fontSize);
	}

	/**
	 * Gets the actual line length with zoom applied and maximum constraint
	 * @returns Line length in pixels
	 */
	getActualLineLength(): number {
		const actualRequested = this.applyZoomToValue(this.settings.lineLength);
		const actualMax = this.getActualMaxLineLength();
		return Math.min(actualRequested, actualMax);
	}

	/**
	 * Calculates the maximum line length based on editor container width
	 * @returns Maximum line length in pixels, with fallback to FALLBACK_LINE_LENGTH
	 */
	getActualMaxLineLength(): number {
		try {
			// Live Preview 모드의 에디터 찾기
			let editorContainer = document.querySelector('.workspace-leaf.mod-active .cm-scroller') as HTMLElement;

			// Reading View 또는 Source 모드 대체
			if (!editorContainer) {
				editorContainer = document.querySelector('.workspace-leaf.mod-active .markdown-preview-view') as HTMLElement;
			}

			if (!editorContainer) {
				editorContainer = document.querySelector('.workspace-leaf.mod-active .cm-editor') as HTMLElement;
			}

			if (editorContainer) {
				const editorStyles = window.getComputedStyle(editorContainer);
				const containerWidth = editorContainer.clientWidth;
				const paddingLeft = parseFloat(editorStyles.paddingLeft) || 0;
				const paddingRight = parseFloat(editorStyles.paddingRight) || 0;

				// 실제 콘텐츠 영역 너비 계산
				let availableWidth = containerWidth - paddingLeft - paddingRight;

				// 추가 마진이 있는 경우 (예: Obsidian의 기본 에디터 마진)
				const marginLeft = parseFloat(editorStyles.marginLeft) || 0;
				const marginRight = parseFloat(editorStyles.marginRight) || 0;
				availableWidth = availableWidth - marginLeft - marginRight;

				// 최소 MIN_SAFE_WIDTH, 최대 계산된 너비의 EDITOR_SAFE_WIDTH_RATIO (안전 마진)
				const safeWidth = Math.floor(availableWidth * EDITOR_SAFE_WIDTH_RATIO);
				return Math.max(MIN_SAFE_WIDTH, safeWidth);
			}

			return FALLBACK_LINE_LENGTH; // Fallback
		} catch (error) {
			console.error('Failed to calculate max line length:', error);
			return FALLBACK_LINE_LENGTH;
		}
	}

	// ============================================================
	// 3. 설정 적용 및 저장
	// ============================================================

	/**
	 * Applies current settings to CSS variables
	 */
	applySettings(): void {
		// Font Size 적용
		const actualFontSize = this.getActualFontSize();
		document.body.style.setProperty('--font-text-size', `${actualFontSize}px`);

		// Line Length 적용 (제약이 이미 적용된 값)
		const actualLineLength = this.getActualLineLength();
		document.body.style.setProperty('--file-line-width', `${actualLineLength}px`);
	}

	/**
	 * Validates settings to ensure all values are within acceptable ranges
	 * @param settings Settings object to validate
	 * @returns Validated settings object
	 */
	validateSettings(settings: ReadableSettingsPluginSettings): ReadableSettingsPluginSettings {
		return {
			...settings,
			zoom: Math.max(settings.zoomMin, Math.min(settings.zoom, settings.zoomMax)),
			fontSize: Math.max(settings.fontSizeMin, Math.min(settings.fontSize, settings.fontSizeMax)),
			lineLength: Math.max(settings.lineLengthMin, settings.lineLength),
			// Ensure min/max values are logical
			fontSizeMin: Math.max(1, Math.min(settings.fontSizeMin, settings.fontSizeMax - 1)),
			fontSizeMax: Math.max(settings.fontSizeMin + 1, settings.fontSizeMax),
			zoomMin: Math.max(1, Math.min(settings.zoomMin, settings.zoomMax - 1)),
			zoomMax: Math.max(settings.zoomMin + 1, settings.zoomMax),
			lineLengthMin: Math.max(100, settings.lineLengthMin)
		};
	}

	async loadSettings(): Promise<void> {
		try {
			const loaded = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
			this.settings = this.validateSettings(loaded);
		} catch (error) {
			console.error('Failed to load settings:', error);
			new Notice('Failed to load Readable Settings. Using defaults.');
			this.settings = { ...DEFAULT_SETTINGS };
		}
	}

	async saveSettings(): Promise<void> {
		try {
			await this.saveData(this.settings);
		} catch (error) {
			console.error('Failed to save settings:', error);
			new Notice('Failed to save Readable Settings.');
		}
	}

	// ============================================================
	// 4. 상태 표시
	// ============================================================

	/**
	 * Updates the status bar with current font size, line length, and zoom level
	 */
	updateStatusBar(): void {
		this.statusBarItem.empty();

		const icon = this.statusBarItem.createSpan({ cls: 'readable-settings-icon' });
		setIcon(icon, 'text');

		this.statusBarItem.createSpan({
			text: ` ${this.getActualFontSize()}px | ${this.getActualLineLength()}px | ${this.settings.zoom}%`,
			cls: 'readable-settings-text'
		});

		this.statusBarItem.addClass('readable-settings-statusbar');
	}

	// ============================================================
	// 5. 슬라이더 업데이트 헬퍼 (통합)
	// ============================================================
	
	/**
	 * Updates slider range and value based on actual (zoomed) values
	 * @param slider The slider element to update
	 * @param minBase Base minimum value
	 * @param maxBase Base maximum value (or dynamic calculation function)
	 * @param getCurrentActual Function that returns the current actual value
	 */
	updateSliderForActualValue(
		slider: HTMLInputElement,
		minBase: number,
		maxBase: number | (() => number),
		getCurrentActual: () => number
	): void {
		let actualMin = this.applyZoomToValue(minBase);
		const actualMax = typeof maxBase === 'function' ? maxBase() : this.applyZoomToValue(maxBase);
		const actualValue = getCurrentActual();

		// min이 max를 초과하는 경우 (zoom이 너무 높을 때)
		// 슬라이더가 의미 있는 범위를 가지도록 min을 조정
		if (actualMin >= actualMax) {
			actualMin = Math.floor(actualMax * SLIDER_MIN_RANGE_RATIO);
		}

		slider.setAttribute('min', actualMin.toString());
		slider.setAttribute('max', actualMax.toString());
		slider.value = actualValue.toString();
	}

	// ============================================================
	// 6. Zoom 단축키 명령
	// ============================================================
	
	/**
	 * Increases zoom level by ZOOM_STEP
	 */
	zoomIn(): void {
		const newZoom = Math.min(this.settings.zoom + ZOOM_STEP, this.settings.zoomMax);
		if (newZoom !== this.settings.zoom) {
			this.settings.zoom = newZoom;
			this.applySettings();
			this.updateStatusBar();
			this.saveSettings();
		}
	}

	/**
	 * Decreases zoom level by ZOOM_STEP
	 */
	zoomOut(): void {
		const newZoom = Math.max(this.settings.zoom - ZOOM_STEP, this.settings.zoomMin);
		if (newZoom !== this.settings.zoom) {
			this.settings.zoom = newZoom;
			this.applySettings();
			this.updateStatusBar();
			this.saveSettings();
		}
	}

	// ============================================================
	// 7. 팝오버 슬라이더 생성 헬퍼 (NEW - DRY 원칙 적용)
	// ============================================================
	
	/**
	 * 팝오버 내부에 사용될 슬라이더 컨트롤을 생성합니다.
	 * @param content 슬라이더를 추가할 부모 엘리먼트
	 * @param label 슬라이더 라벨 (예: 'Zoom', 'Font Size')
	 * @param unit 단위 문자열 (예: '%', 'px')
	 * @param getMin 최소값을 반환하는 함수
	 * @param getMax 최대값을 반환하는 함수
	 * @param getCurrent 현재값을 반환하는 함수
	 * @param step 슬라이더 스텝
	 * @param onInput 'input' 이벤트 핸들러 (실시간)
	 * @param onChange 'change' 이벤트 핸들러 (손 뗄 때)
	 * @param onReset 리셋 버튼 클릭 핸들러
	 * @returns 생성된 슬라이더와 값 표시 엘리먼트
	 */
	private createPopoverSlider(
		content: HTMLElement,
		label: string,
		unit: string,
		getMin: () => number,
		getMax: () => number,
		getCurrent: () => number,
		step: string,
		onInput: (value: number) => void,
		onChange: () => Promise<void>,
		onReset: () => Promise<void>
	): { slider: HTMLInputElement, valueEl: HTMLElement } {
		
		const container = content.createDiv('readable-settings-slider-container');
		const header = container.createDiv('readable-settings-slider-header');
		
		header.createSpan({ 
			text: label,
			cls: 'readable-settings-slider-label'
		});
		
		const valueEl = header.createSpan({ 
			text: `${getCurrent()}${unit}`,
			cls: 'readable-settings-slider-value'
		});

		const resetBtn = header.createDiv('readable-settings-reset-btn');
		setIcon(resetBtn, 'rotate-ccw');
		setTooltip(resetBtn, `Reset ${label}`);
		resetBtn.addEventListener('click', async () => {
			await onReset();
		});

		const slider = container.createEl('input', {
			type: 'range',
			cls: 'readable-settings-slider',
			attr: {
				min: getMin().toString(),
				max: getMax().toString(),
				step: step
			}
		}) as HTMLInputElement;
		slider.value = getCurrent().toString();

		slider.addEventListener('input', () => {
			const value = parseInt(slider.value);
			onInput(value);
		});

		slider.addEventListener('change', async () => {
			await onChange();
		});

		return { slider, valueEl };
	}

	// ============================================================
	// 8. 팝오버 UI
	// ============================================================
	
	togglePopover(_event: MouseEvent): void {
		if (this.popoverEl) {
			this.closePopover();
			return;
		}

		this.popoverEl = document.body.createDiv('readable-settings-popover');
		const popover = this.popoverEl;

		// Add accessibility attributes
		popover.setAttribute('role', 'dialog');
		popover.setAttribute('aria-label', 'Reading Controls');
		popover.setAttribute('aria-modal', 'false');

		// 팝오버 내부 클릭 시 이벤트 전파 중단 (닫히지 않도록)
		popover.addEventListener('click', (e) => {
			e.stopPropagation();
		});

		// Title with close button
		const titleContainer = popover.createDiv('readable-settings-popover-title');
		titleContainer.createSpan({ text: 'Reading Controls' });
		
		const closeBtn = titleContainer.createDiv('readable-settings-close-btn');
		setIcon(closeBtn, 'x');
		closeBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			this.closePopover();
		});

		// Content container
		const content = popover.createDiv('readable-settings-popover-content');

		// ========== 1. Zoom 슬라이더 ==========
		const { slider: zoomSlider, valueEl: zoomValue } = this.createPopoverSlider(
			content,
			'Zoom', '%',
			() => this.settings.zoomMin,
			() => this.settings.zoomMax,
			() => this.settings.zoom,
			'5',
			(value) => { // onInput
				this.settings.zoom = value;
				zoomValue.textContent = `${this.settings.zoom}%`;
				this.applySettings();
				this.updateStatusBar();
				
				// Zoom 변경 시 다른 슬라이더 업데이트
				updateFontSliderActual();
				updateLineLengthSliderActual();
			},
			() => this.saveSettings(), // onChange
			async () => { // onReset
				this.settings.zoom = DEFAULT_SETTINGS.zoom;
				zoomSlider.value = this.settings.zoom.toString();
				zoomValue.textContent = `${this.settings.zoom}%`;
				this.applySettings();
				this.updateStatusBar();
				updateFontSliderActual();
				updateLineLengthSliderActual();
				await this.saveSettings();
			}
		);

		// ========== 2. Font Size 슬라이더 ==========
		const { slider: fontSizeSlider, valueEl: fontSizeValue } = this.createPopoverSlider(
			content,
			'Font Size', 'px',
			() => this.applyZoomToValue(this.settings.fontSizeMin),
			() => this.applyZoomToValue(this.settings.fontSizeMax),
			() => this.getActualFontSize(),
			'1',
			(value) => { // onInput
				this.settings.fontSize = this.removeZoomFromValue(value);
				fontSizeValue.textContent = `${this.getActualFontSize()}px`;
				this.applySettings();
				this.updateStatusBar();
			},
			() => this.saveSettings(), // onChange
			async () => { // onReset
				this.settings.fontSize = DEFAULT_SETTINGS.fontSize;
				updateFontSliderActual();
				this.applySettings();
				this.updateStatusBar();
				await this.saveSettings();
			}
		);

		// Font Size 슬라이더 범위를 업데이트하는 헬퍼
		const updateFontSliderActual = () => {
			this.updateSliderForActualValue(
				fontSizeSlider,
				this.settings.fontSizeMin,
				this.settings.fontSizeMax,
				() => this.getActualFontSize()
			);
			fontSizeValue.textContent = `${this.getActualFontSize()}px`;
		};

		// ========== 3. Line Length 슬라이더 ==========
		const { slider: lineLengthSlider, valueEl: lineLengthValue } = this.createPopoverSlider(
			content,
			'Line Length', 'px',
			() => this.settings.lineLengthMin,
			() => this.getActualMaxLineLength(), // 최대값은 동적
			() => this.getActualLineLength(),
			'10',
			(value) => { // onInput
				this.settings.lineLength = this.removeZoomFromValue(value);
				lineLengthValue.textContent = `${this.getActualLineLength()}px`;
				this.applySettings();
				this.updateStatusBar();
			},
			() => this.saveSettings(), // onChange
			async () => { // onReset
				this.settings.lineLength = DEFAULT_SETTINGS.lineLength;
				updateLineLengthSliderActual();
				this.applySettings();
				this.updateStatusBar();
				await this.saveSettings();
			}
		);

		// Line Length 슬라이더 범위를 업데이트하는 헬퍼
		const updateLineLengthSliderActual = () => {
			// lineLengthSlider는 min/max가 동적이므로 직접 업데이트
			lineLengthSlider.setAttribute('max', this.getActualMaxLineLength().toString());
			lineLengthSlider.value = this.getActualLineLength().toString();
			lineLengthValue.textContent = `${this.getActualLineLength()}px`;
		};

		// Position popover
		const rect = this.statusBarItem.getBoundingClientRect();
		popover.style.bottom = `${window.innerHeight - rect.top + 8}px`;
		popover.style.right = `${window.innerWidth - rect.right}px`;

		// Click outside to close - 리스너를 멤버 변수에 저장
		this.popoverCloseHandler = (e: MouseEvent) => {
			if (!popover.contains(e.target as Node) && !this.statusBarItem.contains(e.target as Node)) {
				this.closePopover();
			}
		};

		// Delay to prevent immediate closure
		setTimeout(() => {
			if (this.popoverCloseHandler) {
				document.addEventListener('click', this.popoverCloseHandler);
			}
		}, POPOVER_CLICK_DELAY);

		// Escape to close - 리스너를 멤버 변수에 저장
		this.popoverEscapeHandler = (e: KeyboardEvent) => {
			if (e.key === 'Escape' && this.popoverEl) {
				this.closePopover();
			}
		};
		document.addEventListener('keydown', this.popoverEscapeHandler);
	}

	/**
	 * Cleans up popover event listeners to prevent memory leaks
	 */
	private cleanupPopoverListeners(): void {
		if (this.popoverCloseHandler) {
			document.removeEventListener('click', this.popoverCloseHandler);
			this.popoverCloseHandler = null;
		}
		if (this.popoverEscapeHandler) {
			document.removeEventListener('keydown', this.popoverEscapeHandler);
			this.popoverEscapeHandler = null;
		}
	}

	/**
	 * Closes the popover and saves settings
	 */
	closePopover(): void {
		if (this.popoverEl) {
			this.popoverEl.remove();
			this.popoverEl = null;
			void this.saveSettings();

			// 이벤트 리스너 명시적으로 제거
			this.cleanupPopoverListeners();
		}
	}
}

// ============================================================
// Settings Tab
// ============================================================

class ReadableSettingsSettingTab extends PluginSettingTab {
	plugin: ReadableSettingsPlugin;

	constructor(app: App, plugin: ReadableSettingsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/**
	 * Creates a text input setting for numeric range configuration
	 * @param container Parent container element
	 * @param name Setting name
	 * @param description Setting description
	 * @param settingKey Key in settings object
	 * @param placeholder Placeholder text
	 * @param validator Validation function that returns true if value is valid
	 */
	private createRangeSettingInput(
		container: HTMLElement,
		name: string,
		description: string,
		settingKey: keyof ReadableSettingsPluginSettings,
		placeholder: string,
		validator: (value: number) => boolean
	): void {
		new Setting(container)
			.setName(name)
			.setDesc(description)
			.addText(text => text
				.setPlaceholder(placeholder)
				.setValue(this.plugin.settings[settingKey].toString())
				.onChange(async (value) => {
					const numValue = parseInt(value);
					if (!isNaN(numValue) && validator(numValue)) {
						(this.plugin.settings[settingKey] as number) = numValue;
						this.plugin.settings = this.plugin.validateSettings(this.plugin.settings);
						this.plugin.applySettings();
						this.plugin.updateStatusBar();
						await this.plugin.saveSettings();
						this.display();
					}
				}));
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		containerEl.createEl('h2', { text: 'Readable Settings' });
		
		containerEl.createDiv({ 
			text: 'Adjust font size, line length, and zoom level for better readability.',
			cls: 'setting-item-description'
		});

		// -------------------- Main Controls --------------------
		containerEl.createEl('h3', { text: 'Reading Controls', cls: 'readable-settings-section-header' });

		// Zoom
		new Setting(containerEl)
			.setName('Zoom')
			.setDesc(`Current zoom level: ${this.plugin.settings.zoom}%`)
			.addSlider(slider => slider
				.setLimits(this.plugin.settings.zoomMin, this.plugin.settings.zoomMax, 5)
				.setValue(this.plugin.settings.zoom)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.zoom = value;
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display(); // Refresh to update dependent sliders
				}))
			.addExtraButton(button => button
				.setIcon('rotate-ccw')
				.setTooltip('Reset to default (100%)')
				.onClick(async () => {
					this.plugin.settings.zoom = DEFAULT_SETTINGS.zoom;
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display();
				}));

		// Font Size
		new Setting(containerEl)
			.setName('Font Size')
			.setDesc(`Base: ${this.plugin.settings.fontSize}px | Actual (with zoom): ${this.plugin.getActualFontSize()}px`)
			.addSlider(slider => slider
				.setLimits(this.plugin.settings.fontSizeMin, this.plugin.settings.fontSizeMax, 1)
				.setValue(this.plugin.settings.fontSize)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.fontSize = value;
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
				}))
			.addExtraButton(button => button
				.setIcon('rotate-ccw')
				.setTooltip('Reset to default (16px)')
				.onClick(async () => {
					this.plugin.settings.fontSize = DEFAULT_SETTINGS.fontSize;
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display();
				}));

		// Line Length
		const actualLineLengthMin = this.plugin.settings.lineLengthMin;
		const actualLineLengthMax = this.plugin.getActualMaxLineLength();
		const actualLineLength = this.plugin.getActualLineLength();
		
		new Setting(containerEl)
			.setName('Line Length')
			.setDesc(`Current: ${actualLineLength}px | Range: ${actualLineLengthMin}px - ${actualLineLengthMax}px`)
			.addSlider(slider => slider
				.setLimits(actualLineLengthMin, actualLineLengthMax, 10)
				.setValue(actualLineLength)
				.setDynamicTooltip()
				.onChange(async (value) => {
					// actual 값을 base로 역산
					this.plugin.settings.lineLength = this.plugin.removeZoomFromValue(value);
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display(); // 설명 텍스트 업데이트
				}))
			.addExtraButton(button => button
				.setIcon('rotate-ccw')
				.setTooltip('Reset to default')
				.onClick(async () => {
					this.plugin.settings.lineLength = DEFAULT_SETTINGS.lineLength;
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display();
				}));

		// Reset All
		new Setting(containerEl)
			.setName('Reset to Defaults')
			.setDesc('Reset Zoom, Font Size, and Line Length to their default values')
			.addButton(button => button
				.setButtonText('Reset to Defaults')
				.setCta()
				.onClick(async () => {
					this.plugin.settings.zoom = DEFAULT_SETTINGS.zoom;
					this.plugin.settings.fontSize = DEFAULT_SETTINGS.fontSize;
					this.plugin.settings.lineLength = DEFAULT_SETTINGS.lineLength;
					
					this.plugin.applySettings();
					this.plugin.updateStatusBar();
					await this.plugin.saveSettings();
					this.display();
				}));

		// -------------------- Slider Range Settings --------------------
		containerEl.createEl('h3', { text: 'Slider Range Settings', cls: 'readable-settings-section-header' });
		containerEl.createDiv({
			text: 'Customize the minimum and maximum values for zoom and font size sliders. Line length maximum is automatically determined by editor width.',
			cls: 'setting-item-description'
		});

		// Zoom Min/Max
		this.createRangeSettingInput(
			containerEl,
			'Zoom - Minimum',
			'Minimum value for zoom slider (recommended: 25-75%)',
			'zoomMin',
			'50',
			(value) => value > 0 && value < this.plugin.settings.zoomMax
		);

		this.createRangeSettingInput(
			containerEl,
			'Zoom - Maximum',
			'Maximum value for zoom slider (recommended: 150-300%)',
			'zoomMax',
			'200',
			(value) => value > this.plugin.settings.zoomMin
		);

		// Font Size Min/Max
		this.createRangeSettingInput(
			containerEl,
			'Font Size - Minimum',
			'Minimum value for font size slider (recommended: 8-16px)',
			'fontSizeMin',
			'12',
			(value) => value > 0 && value < this.plugin.settings.fontSizeMax
		);

		this.createRangeSettingInput(
			containerEl,
			'Font Size - Maximum',
			'Maximum value for font size slider (recommended: 20-32px)',
			'fontSizeMax',
			'24',
			(value) => value > this.plugin.settings.fontSizeMin
		);

		// Line Length Min
		this.createRangeSettingInput(
			containerEl,
			'Line Length - Minimum',
			'Minimum value for line length slider (recommended: 300-500px). Maximum is automatically set based on editor width.',
			'lineLengthMin',
			'300',
			(value) => {
				const physicalMax = this.plugin.getActualMaxLineLength();
				return value > 0 && value < physicalMax;
			}
		);
	}
}