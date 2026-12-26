/**
 * @file 插件主函数
 * @author Emac
 * @date 2025-01-05
 */
import { addIcon, Menu, Notice, Plugin } from 'obsidian';
import { get } from 'svelte/store';

import { t } from './src/i18n';
import { settingsStore } from './src/settings';
import { MinoteSettingTab } from './src/settingTab';
import FileManager from './src/fileManager';
import MinoteApi from './src/minoteApi';
import NoteSyncer from './src/noteSyncer';

const MINOTE_APP_ICON_ID = 'minote-app-icon';
const MINOTE_APP_ICON_SVG = `<defs><linearGradient id="minote-hdr-grad" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#FFC107"/><stop offset="100%" stop-color="#FF9800"/></linearGradient></defs><rect x="8" y="8" width="84" height="84" rx="20" fill="#FFFDF7" stroke="#F59E0B" stroke-width="4"/><path d="M28 8 H72 A20 20 0 0 1 92 28 V34 H8 V28 A20 20 0 0 1 28 8 Z" fill="url(#minote-hdr-grad)"/><circle cx="30" cy="21" r="4" fill="#FFFDF7"/><circle cx="50" cy="21" r="4" fill="#FFFDF7"/><circle cx="70" cy="21" r="4" fill="#FFFDF7"/><rect x="22" y="46" width="56" height="7" rx="3.5" fill="#F59E0B"/><rect x="22" y="61" width="56" height="7" rx="3.5" fill="#CBD5E1"/><rect x="22" y="76" width="38" height="7" rx="3.5" fill="#CBD5E1"/>`;

export default class MinotePlugin extends Plugin {
	private noteSyncer: NoteSyncer;
	private syncing = false;
	private ribbonEl: HTMLElement | null = null;

	async onload() {
		await settingsStore.initialize(this);

		const fileManager = new FileManager(this.app.vault, this.app.metadataCache);
		const minoteApi = new MinoteApi();
		this.noteSyncer = new NoteSyncer(fileManager, minoteApi);

		addIcon(MINOTE_APP_ICON_ID, MINOTE_APP_ICON_SVG);

		this.ribbonEl = this.addRibbonIcon(MINOTE_APP_ICON_ID, t('ribbonTooltip'), (event) => {
			if (event.button === 0) {
				this.startSync();
			}
		});

		this.ribbonEl.addEventListener('contextmenu', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();

			const preventDefaultMouseDown = (mouseDownEvent: MouseEvent) => {
				mouseDownEvent.preventDefault();
			};

			window.addEventListener('mousedown', preventDefaultMouseDown);

			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle(t('cmdSync'))
					.setIcon('refresh-ccw')
					.onClick(() => {
						this.startSync();
					})
			);

			menu.addItem((item) =>
				item
					.setTitle(t('cmdForceSync'))
					.setIcon('refresh-ccw-dot')
					.onClick(() => {
						this.startSync(true);
					})
			);

			menu.showAtMouseEvent(event);
			menu.onHide(() => {
				window.removeEventListener('mousedown', preventDefaultMouseDown);
			});
		});

		this.addCommand({
			id: 'sync',
			name: t('cmdSync'),
			callback: () => {
				this.startSync();
			}
		});

		this.addCommand({
			id: 'force-sync',
			name: t('cmdForceSync'),
			callback: () => {
				this.startSync(true);
			}
		});

		this.addSettingTab(new MinoteSettingTab(this.app, this));
	}

	refreshUiLocale() {
		if (this.ribbonEl) {
			this.ribbonEl.setAttribute('aria-label', t('ribbonTooltip'));
		}
	}

	async resetSettings(): Promise<boolean> {
		if (this.syncing) {
			return false;
		}
		await settingsStore.actions.reset();
		this.refreshUiLocale();
		return true;
	}

	async startSync(force = false) {
		if (this.syncing) {
			new Notice(t('noticeAlreadySyncing'));
			return;
		}
		const { cookie, host } = get(settingsStore);
		if (!cookie || !cookie.trim()) {
			new Notice(t('noticeNoCookie', { host }), 8000);
			return;
		}
		this.syncing = true;
		try {
			new Notice(t('noticeSyncStart'));
			const result = await this.noteSyncer.sync(force);
			const parts: string[] = [t('noticeSyncSummarySynced', { count: result.syncedCount })];
			if (result.deletedCount > 0) {
				parts.push(t('noticeSyncSummaryDeleted', { count: result.deletedCount }));
			}
			if (result.skippedEncryptedCount > 0) {
				parts.push(t('noticeSyncSummarySkipped', { count: result.skippedEncryptedCount }));
			}
			new Notice(t('noticeSyncSummary', { parts: parts.join(', ') }));
		} catch (e) {
			const detail = e instanceof Error ? e.message : String(e);
			new Notice(t('noticeSyncError', { host, detail }), 8000);
			console.error('[minote plugin] failed to sync MI notes', e);
		} finally {
			this.syncing = false;
		}
	}

	onunload() {
	}
}
