/**
 * @file 登录页面
 * @author Emac
 * @date 2025-01-05
 */
const { remote } = require('electron');
import type { BrowserWindow, WebContents } from 'electron';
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

export default class MinoteLoginModel {
	private modal: BrowserWindow;
	private profileRetrieved: boolean = false;
	private capturedCookie: string = '';
	private capturedHost: string = '';
	private completed: boolean = false;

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
			this.modal.setTitle(t('modalLoginTitle'));
			this.modal.show();
		});

		const webContents: WebContents = this.modal.webContents;
		const session = webContents.session;
		installPopupHandler(
			this.modal,
			['https://account.xiaomi.com', `https://${get(settingsStore).host}`],
			(popup) => {
				if (!popup.isDestroyed()) {
					this.listenOnProfileResponse(popup);
				}
			}
		);

		const loginFilter = {
			urls: [
				'https://account.xiaomi.com/fe/service/account?cUserId=*',
				'https://i.mi.com/status/lite/profile*',
				'https://*.i.mi.com/status/lite/profile*'
			]
		};
		session.webRequest.onCompleted(loginFilter, async (details: any) => {
			if (this.modal.isDestroyed() || this.completed) {
				return;
			}
			if (details.url.startsWith('https://account.xiaomi.com/fe/service/account')) {
				if (details.statusCode === 200) {
					void this.modal.loadURL(`https://${get(settingsStore).host}/note/h5`);
				}
				return;
			}
			if (isProfileUrl(details.url) && details.statusCode === 200) {
				let detectedHost = get(settingsStore).host;
				try {
					detectedHost = new URL(details.url).hostname || detectedHost;
				} catch {
					// Mantiene l'host corrente in caso di URL non analizzabile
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

					const startTime = Date.now();
					while (!this.profileRetrieved && Date.now() - startTime < 2500) {
						await new Promise(resolve => setTimeout(resolve, 500));
					}
					if (!get(settingsStore).user) {
						settingsStore.actions.setUser(t('defaultUserLabel'));
					}
					if (this.modal.isDestroyed()) {
						return;
					}
					settingTab.display();
					this.modal.close();
				}
			}
		});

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

		this.modal.once('closed', () => {
			try {
				session.webRequest.onCompleted(null);
				session.webRequest.onSendHeaders(null);
			} catch {
				// Sessione già chiusa
			}
		});

		this.listenOnProfileResponse(webContents);
	}

	listenOnProfileResponse(webContents: any) {
		try {
			webContents.debugger.attach('1.3');
			webContents.debugger.on('message', (event: any, method: any, params: any) => {
				if (method === 'Network.responseReceived') {
					if (isProfileUrl(params.response.url)) {
						webContents.debugger.sendCommand('Network.getResponseBody', { requestId: params.requestId }).then((response: any) => {
							try {
								const profile = JSON.parse(response.body);
								const nickname = profile?.data?.nickname;
								if (nickname) {
									settingsStore.actions.setUser(nickname);
									this.profileRetrieved = true;
								}
							} catch {
								// Ignora risposte non JSON o incomplete
							}
						}).catch(() => {
							// Ignora se il body non è disponibile
						});
					}
				}
			});
			webContents.debugger.sendCommand('Network.enable');
		} catch (err) {
			console.error('[minote plugin] debugger attach failed: ', err);
		}
	}

	async doLogin() {
		await this.modal.loadURL('https://account.xiaomi.com/fe/service/login/qrcode');
	}

	onClose() {
		this.modal.close();
	}
}
