/**
 * @file 外部浏览器自动登录服务
 *
 * 原理：
 * 1. 启动一个使用独立用户目录的 Chrome/Edge（带 CDP 远程调试端口）；
 * 2. 在外部浏览器中正常登录小米账号；
 * 3. 插件通过 CDP 轮询浏览器的 Cookie 库（能拿到 HttpOnly Cookie）；
 * 4. 用拿到的 Cookie 请求 i.mi.com 的 profile 接口验证登录；
 * 5. 验证成功后自动保存 Cookie 并关闭调试浏览器。
 */
import { Notice, requestUrl } from 'obsidian';
import { get } from 'svelte/store';
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';

import MinoteApi from './minoteApi';
import { settingsStore } from './settings';

export interface LoginResult {
	success: boolean;
	cancelled?: boolean;
	message: string;
}

interface CdpTarget {
	id: string;
	type: string;
	url: string;
	title?: string;
	webSocketDebuggerUrl?: string;
}

interface CdpCookie {
	name: string;
	value: string;
}

interface CdpResponse {
	id?: number;
	result?: {
		cookies?: CdpCookie[];
	};
	error?: { message?: string };
}

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 1500;

export default class ExternalLoginService {
	private child: ChildProcess | null = null;
	private childExited = false;
	private childExitedAt = 0;
	private cancelled = false;
	private running = false;
	private forcedNavigation = new Set<string>();
	private readonly api = new MinoteApi();

	isRunning(): boolean {
		return this.running;
	}

	/**
	 * 在外部浏览器中登录（打开二维码登录页）。
	 */
	async startLogin(): Promise<LoginResult> {
		return this.runFlow('https://account.xiaomi.com/fe/service/login/qrcode');
	}

	/**
	 * 刷新 Cookie。如果独立浏览器目录里还保持着登录状态，
	 * 会自动直接抓取；否则会打开登录页等待用户登录。
	 */
	async startRefreshCookie(): Promise<LoginResult> {
		return this.runFlow(`https://${get(settingsStore).host}/note/h5`);
	}

	async logout(clearBrowserProfile = true): Promise<void> {
		this.cancel();
		settingsStore.actions.clearCookie();
		if (clearBrowserProfile) {
			await this.clearBrowserProfile();
		}
	}

	cancel(): void {
		this.cancelled = true;
		this.stopBrowser();
	}

	dispose(): void {
		this.cancelled = true;
		this.stopBrowser();
	}

	private async runFlow(url: string): Promise<LoginResult> {
		if (this.running) {
			return { success: false, message: '登录流程正在进行中，请稍候' };
		}

		this.running = true;
		this.cancelled = false;
		this.forcedNavigation.clear();
		try {
			const browserPath = this.detectBrowserPath();
			if (!browserPath) {
				return {
					success: false,
					message: '未找到 Chrome/Edge/Chromium，请在插件高级设置里手动指定浏览器路径'
				};
			}

			const profileDir = this.getProfileDir();
			fs.mkdirSync(profileDir, { recursive: true });

			const port = await this.pickFreePort();
			const child = spawn(
				browserPath,
				[
					`--remote-debugging-port=${port}`,
					`--user-data-dir=${profileDir}`,
					'--no-first-run',
					'--no-default-browser-check',
					'--disable-infobars',
					'--disable-session-crashed-bubble',
					`--app=${url}`,
					'--window-size=960,720'
				],
				{ stdio: 'ignore' }
			);
			this.child = child;
			this.childExited = false;
			this.childExitedAt = 0;

			child.once('error', (err) => {
				console.error('[minote plugin] failed to start browser', err);
				this.childExited = true;
				this.childExitedAt = Date.now();
			});

			child.once('exit', () => {
				this.childExited = true;
				this.childExitedAt = Date.now();
			});

			new Notice('Minote Sync：已在外部浏览器打开登录页面，登录成功后会自动保存，无需手动操作');

			const result = await this.waitForValidCookie(port);
			return result;
		} catch (err) {
			console.error('[minote plugin] external login failed', err);
			return { success: false, message: '外部浏览器登录流程异常，请查看开发者控制台日志' };
		} finally {
			this.running = false;
			this.stopBrowser();
		}
	}

	private async waitForValidCookie(port: number): Promise<LoginResult> {
		const deadline = Date.now() + LOGIN_TIMEOUT_MS;

		while (Date.now() < deadline) {
			if (this.cancelled) {
				return { success: false, cancelled: true, message: '已取消登录' };
			}

			// 浏览器进程提前退出（例如配置目录被旧进程占用）时快速失败，
			// 不要傻等 5 分钟。
			if (this.childExited && Date.now() - this.childExitedAt > 5000) {
				return {
					success: false,
					message: '浏览器进程意外退出。可能已有一个使用相同配置目录的浏览器实例，请关闭后重试'
				};
			}

			try {
				const targets = await this.fetchTargets(port);
				for (const target of targets) {
					if (target.type !== 'page' || !target.webSocketDebuggerUrl) {
						continue;
					}

					// 小米账号已经登录成功，但页面停在
					// account.xiaomi.com/fe/service/account 时，i.mi.com
					// 的 Cookie 还没有种下。这里复刻原插件的做法：强制把
					// 这个标签页导航到 i.mi.com/note/h5，完成跨域登录交接。
					if (
						target.url.startsWith('https://account.xiaomi.com/fe/service/account?cUserId=') &&
						!this.forcedNavigation.has(target.id)
					) {
						this.forcedNavigation.add(target.id);
						await this.navigatePage(target, `https://${get(settingsStore).host}/note/h5`);
						continue;
					}

					const cookies = await this.readCookies(target);
					const cookieHeader = this.buildCookieHeader(cookies);
					if (!cookieHeader) {
						continue;
					}

					const profile = await this.api.checkProfile(cookieHeader);
					if (profile.ok) {
						settingsStore.actions.setCookie(cookieHeader);
						settingsStore.actions.setUser(profile.nickname || '小米账号');
						new Notice(`Minote Sync：登录成功（${profile.nickname || '小米账号'}），Cookie 已自动保存`);
						return { success: true, message: '登录成功' };
					}
				}
			} catch (err) {
				// 浏览器刚启动时 CDP 端口还没就绪，忽略并继续轮询
				console.debug('[minote plugin] CDP probe failed', err);
			}

			await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
		}

		return { success: false, message: '等待登录超时（5 分钟），请重试' };
	}

	private async fetchTargets(port: number): Promise<CdpTarget[]> {
		try {
			const resp = await requestUrl({
				url: `http://127.0.0.1:${port}/json`,
				method: 'GET',
				headers: { 'Accept': 'application/json' }
			});
			if (resp.status === 200 && Array.isArray(resp.json)) {
				return resp.json as CdpTarget[];
			}
		} catch (err) {
			// not ready yet
		}
		return [];
	}

	private readCookies(target: CdpTarget): Promise<CdpCookie[]> {
		return new Promise((resolve) => {
			let settled = false;
			let ws: WebSocket | null = null;
			let nextId = 1;
			const pending = new Map<number, (msg: CdpResponse) => void>();

			const finish = (cookies: CdpCookie[]) => {
				if (settled) {
					return;
				}
				settled = true;
				clearTimeout(timer);
				try {
					ws?.terminate();
				} catch (_) {
					// ignore
				}
				resolve(cookies);
			};

			const timer = setTimeout(() => finish([]), 5000);

			try {
				ws = new WebSocket(target.webSocketDebuggerUrl as string, {
					handshakeTimeout: 4000,
					maxPayload: 8 * 1024 * 1024
				});
			} catch (_) {
				finish([]);
				return;
			}

			ws.on('open', () => {
				if (!ws) {
					finish([]);
					return;
				}

				// 打开网络域，确保能读取完整 Cookie（包含 HttpOnly）
				const enableId = nextId++;
				ws.send(JSON.stringify({ id: enableId, method: 'Network.enable' }));

				const cookieId = nextId++;
				pending.set(cookieId, (msg) => {
					const cookies = (msg?.result?.cookies || []) as CdpCookie[];
					finish(cookies);
				});
				ws.send(
					JSON.stringify({
						id: cookieId,
						method: 'Network.getCookies',
						params: {
							urls: [
								`https://${get(settingsStore).host}/`,
								`https://${get(settingsStore).host}/note/h5`,
								`https://${get(settingsStore).host}/status/lite/profile`
							]
						}
					})
				);
			});

			ws.on('message', (data: Buffer) => {
				try {
					const msg = JSON.parse(data.toString()) as CdpResponse;
					if (msg.id && pending.has(msg.id)) {
						pending.get(msg.id)?.(msg);
						pending.delete(msg.id);
					}
				} catch (_) {
					// ignore malformed messages
				}
			});

			ws.on('error', () => finish([]));
			ws.on('close', () => finish([]));
		});
	}

	private navigatePage(target: CdpTarget, url: string): Promise<void> {
		return new Promise((resolve) => {
			let settled = false;
			let ws: WebSocket | null = null;
			let nextId = 1;
			const pending = new Map<number, () => void>();

			const finish = () => {
				if (settled) {
					return;
				}
				settled = true;
				clearTimeout(timer);
				try {
					ws?.terminate();
				} catch (_) {
					// ignore
				}
				resolve();
			};

			const timer = setTimeout(() => finish(), 5000);

			try {
				ws = new WebSocket(target.webSocketDebuggerUrl as string, {
					handshakeTimeout: 4000,
					maxPayload: 2 * 1024 * 1024
				});
			} catch (_) {
				finish();
				return;
			}

			ws.on('open', () => {
				if (!ws) {
					finish();
					return;
				}

				const enableId = nextId++;
				ws.send(JSON.stringify({ id: enableId, method: 'Page.enable' }));

				const navigateId = nextId++;
				pending.set(navigateId, () => finish());
				ws.send(JSON.stringify({ id: navigateId, method: 'Page.navigate', params: { url } }));
			});

			ws.on('message', (data: Buffer) => {
				try {
					const msg = JSON.parse(data.toString()) as CdpResponse;
					if (msg.id && pending.has(msg.id)) {
						pending.get(msg.id)?.();
						pending.delete(msg.id);
					}
				} catch (_) {
					// ignore malformed messages
				}
			});

			ws.on('error', () => finish());
			ws.on('close', () => finish());
		});
	}

	private buildCookieHeader(cookies: CdpCookie[]): string {
		if (!cookies.length) {
			return '';
		}
		return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
	}

	/**
	 * 查找浏览器可执行文件：优先用户设置，其次常见安装位置 / PATH。
	 */
	detectBrowserPath(): string {
		const configured = get(settingsStore).browserPath.trim();
		if (configured && fs.existsSync(configured)) {
			return configured;
		}

		const candidates: string[] = [];
		if (process.platform === 'win32') {
			const pf = process.env['PROGRAMFILES'] || 'C:\\Program Files';
			const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
			const local = process.env['LOCALAPPDATA'] || '';
			candidates.push(
				path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
				path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
				path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
				path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
				path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
				path.join(local, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
				path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
				path.join(pf86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
			);
		} else if (process.platform === 'darwin') {
			candidates.push(
				'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
				'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
				'/Applications/Chromium.app/Contents/MacOS/Chromium',
				'/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
				'/Applications/Arc.app/Contents/MacOS/Arc'
			);
		} else {
			for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
				const found = spawnSync('which', [name], { encoding: 'utf8' });
				const line = found.stdout?.trim();
				if (line) {
					candidates.push(line);
				}
			}
		}

		for (const candidate of candidates) {
			if (candidate && fs.existsSync(candidate)) {
				return candidate;
			}
		}
		return '';
	}

	getProfileDir(): string {
		const configured = get(settingsStore).browserProfileDir.trim();
		if (configured) {
			return configured;
		}
		return path.join(os.homedir(), '.minote-sync', 'browser-profile');
	}

	private async pickFreePort(): Promise<number> {
		for (let i = 0; i < 20; i++) {
			const port = 20000 + Math.floor(Math.random() * 20000);
			if (await this.isPortFree(port)) {
				return port;
			}
		}
		return 39231;
	}

	private isPortFree(port: number): Promise<boolean> {
		return new Promise((resolve) => {
			const server = net.createServer();
			server.once('error', () => resolve(false));
			server.once('listening', () => {
				server.close(() => resolve(true));
			});
			server.listen(port, '127.0.0.1');
		});
	}

	private stopBrowser(): void {
		const child = this.child;
		this.child = null;
		if (!child) {
			return;
		}

		try {
			child.kill('SIGTERM');
		} catch (_) {
			// already exited
		}

		// 双保险：2 秒后仍未退出则强制结束
		setTimeout(() => {
			try {
				child.kill('SIGKILL');
			} catch (_) {
				// already exited
			}
		}, 2000);
	}

	async clearBrowserProfile(): Promise<void> {
		const profileDir = this.getProfileDir();
		const resolved = path.resolve(profileDir);
		const home = path.resolve(os.homedir());

		// 安全护栏：只允许删除用户主目录下的目录，避免误删
		if (resolved === home || resolved === path.parse(resolved).root || !resolved.startsWith(home + path.sep)) {
			new Notice('Minote Sync：为安全起见，未删除外部浏览器配置目录（目录不在用户主目录下）');
			return;
		}

		try {
			fs.rmSync(resolved, { recursive: true, force: true });
			new Notice('Minote Sync：已清除外部浏览器中的登录状态');
		} catch (err) {
			console.error('[minote plugin] failed to remove browser profile', err);
			new Notice('Minote Sync：清除外部浏览器登录状态失败，请稍后重试');
		}
	}
}
