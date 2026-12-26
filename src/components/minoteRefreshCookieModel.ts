/**
 * @file 刷新Cookie页面
 * @author Emac
 * @date 2025-01-18
 */
const { remote } = require('electron');
import type { BrowserWindow } from 'electron';
import { get } from 'svelte/store';

import { t } from '../i18n';
import { settingsStore } from '../settings';
import type { MinoteSettingTab } from '../settingTab';
import { installPopupHandler } from './windowPopupHandler';

function isProfileUrl(url: string): boolean {
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== 'https:') {
			return false;
		}
		const isMiCloud = parsed.hostname === 'i.mi.com' || parsed.hostname.endsWith('.i.mi.com');
		return isMiCloud && parsed.pathname.indexOf('/status/lite/profile') === 0;
	} catch {
		return false;
	}
}

export default class MinoteRefreshCookieModel {
	private readonly modal: BrowserWindow;
	private readonly cloudOrigin = `https://${get(settingsStore).host}`;
	private capturedCookie = '';
	private capturedHost = '';
	private completed = false;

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
			this.modal.setTitle(t('modalRefreshTitle'));
			this.modal.show();
		});

		installPopupHandler(this.modal, ['https://account.xiaomi.com', this.cloudOrigin]);

		const session = this.modal.webContents.session;
		const cookieFilter = {
			urls: [
				'https://i.mi.com/status/lite/profile*',
				'https://*.i.mi.com/status/lite/profile*'
			]
		};

		session.webRequest.onSendHeaders(cookieFilter, (details: any) => {
			if (this.modal.isDestroyed() || this.completed) {
				return;
			}
			const headers = details.requestHeaders || {};
			const rawCookie: string = headers['Cookie'] || headers['cookie'] || '';
			if (rawCookie && rawCookie.indexOf('serviceToken=') !== -1) {
				this.capturedCookie = rawCookie;
				try {
					this.capturedHost = new URL(details.url).hostname;
				} catch {
					this.capturedHost = '';
				}
			}
		});

		session.webRequest.onCompleted(cookieFilter, async (details: any) => {
			if (this.modal.isDestroyed() || this.completed) {
				return;
			}
			if (isProfileUrl(details.url) && details.statusCode === 200) {
				let detectedHost = get(settingsStore).host;
				try {
					detectedHost = new URL(details.url).hostname || detectedHost;
				} catch {
					// Mantiene l'host corrente
				}

				let finalCookie = this.capturedCookie;
				if (!finalCookie || finalCookie.indexOf('serviceToken=') === -1) {
					try {
						const cookies = await session.cookies.get({ url: details.url });
						finalCookie = cookies
							.map((c: Electron.Cookie) => `${c.name}=${c.value}`)
							.join('; ');
					} catch (err) {
						console.error('[minote plugin] failed to read session cookies:', err);
					}
				}

				if (finalCookie && finalCookie.indexOf('serviceToken=') !== -1) {
					this.completed = true;
					settingsStore.actions.setHost(this.capturedHost || detectedHost);
					settingsStore.actions.setCookie(finalCookie);
					if (!this.modal.isDestroyed()) {
						settingTab.display();
						this.modal.close();
					}
				}
			}
		});

		this.modal.once('closed', () => {
			try {
				session.webRequest.onCompleted(null);
				session.webRequest.onSendHeaders(null);
			} catch {
				// Sessione già chiusa
			}
		});
	}

	async doRefreshCookie() {
		await this.modal.loadURL(`${this.cloudOrigin}/note/h5`);
	}

	onClose() {
		this.modal.close();
	}
}
