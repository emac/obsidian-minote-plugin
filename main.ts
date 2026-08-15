/**
 * @file 插件主函数
 * @author Emac (external-browser login contribution by Halo0sama)
 * @date 2025-01-05
 */
import { Menu, Notice, Platform, Plugin } from 'obsidian';
import { get } from 'svelte/store';

import { settingsStore } from './src/settings';
import { MinoteSettingTab } from './src/settingTab';
import FileManager from './src/fileManager';
import MinoteApi from './src/minoteApi';
import NoteSyncer from './src/noteSyncer';
import ExternalLoginService from './src/externalLogin';

export default class MinotePlugin extends Plugin {
	private noteSyncer: NoteSyncer;
	private externalLogin: ExternalLoginService;
	private syncing = false;

	async onload() {
		await settingsStore.initialize(this);

		const fileManager = new FileManager(this.app.vault, this.app.metadataCache);
		const minoteApi = new MinoteApi();
		this.noteSyncer = new NoteSyncer(fileManager, minoteApi);
		this.externalLogin = new ExternalLoginService();

		const ribbonEl = this.addRibbonIcon('cloud-download', '同步小米笔记', (event) => {
			if (event.button === 0) {
				this.startSync();
			}
		});

		ribbonEl.addEventListener('contextmenu', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation(); // 阻止事件传播

			const preventDefaultMouseDown = (mouseDownEvent: MouseEvent) => {
				mouseDownEvent.preventDefault();
			};

			// 额外阻止mousedown事件的默认行为
			window.addEventListener('mousedown', preventDefaultMouseDown);

			const menu = new Menu();
			menu.addItem((item) =>
				item
					.setTitle('同步小米笔记')
					.setIcon('refresh-ccw')
					.onClick(() => {
						this.startSync();
					})
			);

			menu.addItem((item) =>
				item
					.setTitle('强制同步小米笔记')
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
			name: '同步小米笔记',
			callback: () => {
				this.startSync();
			}
		});

		this.addCommand({
			id: 'force-sync',
			name: '强制同步小米笔记',
			callback: () => {
				this.startSync(true);
			}
		});

		this.addCommand({
			id: 'login',
			name: '使用外部浏览器登录小米云服务',
			callback: async () => {
				const result = await this.externalLogin.startLogin();
				if (!result.success) {
					new Notice(`Minote Sync：${result.message}`);
				}
			}
		});

		this.addCommand({
			id: 'refresh-cookie',
			name: '刷新小米云服务 Cookie（外部浏览器）',
			callback: async () => {
				const result = await this.externalLogin.startRefreshCookie();
				if (!result.success) {
					new Notice(`Minote Sync：${result.message}`);
				}
			}
		});

		this.addCommand({
			id: 'logout',
			name: '注销小米云服务登录',
			callback: async () => {
				await this.externalLogin.logout(true);
				new Notice('Minote Sync：已注销');
			}
		});

		this.addSettingTab(new MinoteSettingTab(this.app, this));
	}

	async startSync(force = false) {
		if (this.syncing) {
			new Notice('正在同步小米笔记，请勿重复点击');
			return;
		}
		if (!get(settingsStore).cookie) {
			new Notice('尚未登录小米云服务，请先执行「使用外部浏览器登录小米云服务」');
			return;
		}
		this.syncing = true;
		try {
			new Notice('开始同步小米笔记...');
			const syncedCount = await this.noteSyncer.sync(force);
			new Notice(`已同步 ${syncedCount} 篇小米笔记`);
		} catch (e) {
			new Notice('同步小米笔记异常，请使用「刷新小米云服务 Cookie（外部浏览器）」后重试');
			console.error('[minote plugin] failed to sync MI notes', e);
		} finally {
			this.syncing = false;
		}
	}

	onunload() {
		this.externalLogin?.dispose();
	}
}
