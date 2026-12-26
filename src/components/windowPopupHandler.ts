import type { BrowserWindow, WebContents } from 'electron';

declare global {
	namespace Electron.CrossProcessExports {
		// Obsidian 通过 require('electron') 提供 @electron/remote
		const remote: {
			BrowserWindow: typeof BrowserWindow;
			getCurrentWindow(): BrowserWindow;
			getGlobal(name: 'Function'): FunctionConstructor;
		};
	}
}

function keepLinksInside(
	win: BrowserWindow,
	allowedOrigins: readonly string[],
	observePopup?: (webContents: WebContents) => void
): void {
	const isAllowedUrl = (url: string): boolean => {
		try {
			const { protocol, origin, hostname, username, password } = new URL(url);
			if (protocol !== 'https:' || username || password) {
				return false;
			}
			if (allowedOrigins.includes(origin)) {
				return true;
			}
			return (
				hostname === 'i.mi.com' ||
				hostname.endsWith('.i.mi.com') ||
				hostname === 'xiaomi.com' ||
				hostname.endsWith('.xiaomi.com') ||
				hostname === 'mi.com' ||
				hostname.endsWith('.mi.com')
			);
		} catch {
			return false;
		}
	};

	const webContents = win.webContents;
	// remote 会将传入的函数代理为回调，因此这里直接使用主进程中的窗口构造函数
	const PopupWindow = win.constructor as typeof BrowserWindow;
	// 替换 Obsidian 为此窗口注册的默认弹窗处理器
	webContents.setWindowOpenHandler(({ url, referrer, postBody }) => {
		if (isAllowedUrl(url)) {
			const child = new PopupWindow({
				parent: win,
				width: 640,
				height: 480,
				show: false,
				webPreferences: {
					nodeIntegration: false,
					contextIsolation: true,
					sandbox: true,
					session: webContents.session
				}
			});
			keepLinksInside(child, allowedOrigins, observePopup);
			const childContents = child.webContents;
			if (observePopup) {
				observePopup(childContents);
			}

			const closeChild = () => {
				if (!child.isDestroyed()) {
					child.destroy();
				}
			};
			win.once('closed', closeChild);
			child.once('closed', () => win.removeListener('closed', closeChild));

			let extraHeaders: string | undefined;
			if (postBody) {
				extraHeaders = `Content-Type: ${postBody.contentType}`;
				if (postBody.boundary) {
					extraHeaders += `; boundary=${postBody.boundary}`;
				}
			}
			const showChild = () => {
				if (!isAllowedUrl(childContents.getURL())) {
					return;
				}
				childContents.removeListener('did-finish-load', showChild);
				child.show();
			};
			childContents.on('did-finish-load', showChild);
			void child.loadURL(url, { httpReferrer: referrer, postData: postBody?.data, extraHeaders })
				.catch((error: NodeJS.ErrnoException) => {
					if (error.code !== 'ERR_ABORTED') {
						closeChild();
						console.error('[minote plugin] failed to load popup page');
						return;
					}
					// 页面可能用新的导航替换了初始加载，等活动导航结束再清理空窗口
					setImmediate(function closeIfIdle() {
						if (child.isDestroyed() || child.isVisible()) {
							return;
						}
						if (childContents.isLoadingMainFrame()) {
							childContents.once('did-stop-loading', closeIfIdle);
						} else {
							closeChild();
						}
					});
				});
		}
		return { action: 'deny' };
	});
	// Obsidian 的默认监听器会把页面跳转交给系统浏览器
	// 在此插件窗口上改用插件自己的导航规则
	webContents.removeAllListeners('will-navigate');
	webContents.on('will-navigate', (event, url) => {
		if (!isAllowedUrl(event.url ?? url)) {
			event.preventDefault();
		}
	});
	webContents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
		if ((event.isMainFrame ?? isMainFrame) && !isAllowedUrl(event.url ?? url)) {
			event.preventDefault();
		}
	});
}

export function installPopupHandler(
	win: BrowserWindow,
	allowedOrigins: readonly string[],
	observePopup?: (webContents: WebContents) => void
): void {
	const { remote } = require('electron');
	// 弹窗处理器必须在主进程中同步执行。
	// 主进程只编译打包后的函数，允许的来源列表通过参数传入。
	const installInMain = remote.getGlobal('Function')(
		`return (${keepLinksInside.toString()})`
	)();
	installInMain(win, allowedOrigins, observePopup);
}
