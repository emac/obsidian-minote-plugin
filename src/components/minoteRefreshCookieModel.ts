/**
 * @file 刷新Cookie页面
 * @author Emac
 * @date 2025-01-18
 */
const { remote } = require('electron');
import type { BrowserWindow } from 'electron';
import { get } from 'svelte/store';

import { settingsStore } from '../settings';
import type { MinoteSettingTab } from '../settingTab';
import { installPopupHandler } from './windowPopupHandler';

export default class MinoteRefreshCookieModel {
	private readonly modal: BrowserWindow;
	private readonly cloudOrigin = `https://${get(settingsStore).host}`;

	constructor(settingTab: MinoteSettingTab) {
		const { BrowserWindow: RemoteBrowserWindow } = remote;
		this.modal = new RemoteBrowserWindow({
			parent: remote.getCurrentWindow(),
			width: 960,
			height: 540,
			show: false,
			webPreferences: {
				nodeIntegration: false,
				contextIsolation: true,
				sandbox: true
			}
		});

		this.modal.once('ready-to-show', () => {
			this.modal.setTitle('刷新小米云服务Cookie，点击【使用小米账号登录】');
			this.modal.show();
		});

		installPopupHandler(this.modal, ['https://account.xiaomi.com', this.cloudOrigin]);

		const cookieFilter = {
			urls: [`${this.cloudOrigin}/status/lite/profile?ts=*`]
		};
		this.modal.webContents.session.webRequest.onSendHeaders(cookieFilter, (details) => {
			if (this.modal.isDestroyed()) {
				return;
			}
			const cookie = details.requestHeaders['Cookie'];
			if (cookie) {
				settingsStore.actions.setCookie(cookie);
				settingTab.display();
				this.modal.close();
			} else {
				this.modal.reload();
			}
		});
	}

	async doRefreshCookie() {
		await this.modal.loadURL(this.cloudOrigin);
	}

	onClose() {
		this.modal.close();
	}
}
