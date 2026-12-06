/**
 * @file 注销页面
 * @author Emac
 * @date 202-01-05
 */
const { remote } = require('electron');
import type { BrowserWindow } from 'electron';
import { get } from 'svelte/store';

import { settingsStore } from '../settings';
import type { MinoteSettingTab } from '../settingTab';
import { installPopupHandler } from './windowPopupHandler';

const LOGOUT_ORIGIN = 'https://logout.account.xiaomi.com';

export default class MinoteLogoutModel {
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
			this.modal.setTitle('注销小米云服务，点击头像选择【退出】');
			this.modal.show();
		});

		installPopupHandler(this.modal, ['https://account.xiaomi.com', LOGOUT_ORIGIN, this.cloudOrigin]);

		const session = this.modal.webContents.session;
		const filter = {
			urls: [`${LOGOUT_ORIGIN}/logout*`]
		};
		session.webRequest.onCompleted(filter, (details) => {
			if (details.statusCode === 200 && !this.modal.isDestroyed()) {
				settingsStore.actions.clearCookie();
				settingTab.display();
				this.modal.close();
			}
		});
	}

	async doLogout() {
		await this.modal.loadURL(this.cloudOrigin);
	}

	onClose() {
		this.modal.close();
	}
}
