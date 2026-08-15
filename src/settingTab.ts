/**
 * @file 插件设置页面
 */
import { PluginSettingTab, Setting, Notice, Platform } from 'obsidian';
import type { App } from 'obsidian';
import { get } from 'svelte/store';
import pickBy from 'lodash.pickby';

import MinotePlugin from 'main';
import { settingsStore } from './settings';
import ExternalLoginService from './externalLogin';

export class MinoteSettingTab extends PluginSettingTab {
	plugin: MinotePlugin;
	externalLogin: ExternalLoginService;

	constructor(app: App, plugin: MinotePlugin) {
		super(app, plugin);
		this.plugin = plugin;
		this.externalLogin = new ExternalLoginService();
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		const isCookieValid = get(settingsStore).isCookieValid;
		if (Platform.isDesktopApp) {
			if (isCookieValid) {
				this.showLogout();
			} else {
				this.showLogin();
			}
		}

		this.notebookFolder();
		this.advancedSettings();
	}

	private showLogin(): void {
		const desc = document.createRange().createContextualFragment(
			`点击登录后会自动打开外部浏览器（Chrome/Edge），完成小米账号登录后插件自动抓取 Cookie 并保存，<b>无需手动复制</b>。`
		);

		new Setting(this.containerEl)
			.setName('登录小米云服务（外部浏览器）')
			.setDesc(desc)
			.addButton((button) => {
				return button
					.setButtonText('登录')
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						const result = await this.externalLogin.startLogin();
						if (!result.success) {
							new Notice(`Minote Sync：${result.message}`);
						}
						this.display();
					});
			});
	}

	private showLogout(): void {
		const desc = document.createRange().createContextualFragment(
			`1. 刷新Cookie：自动打开外部浏览器并读取登录状态；浏览器仍有效时会全自动完成，已过期则登录后自动完成。<br>
             2. 注销：清除插件中的 Cookie，并删除外部浏览器专用登录目录（下次登录需重新扫码）。`
		);

		new Setting(this.containerEl)
			.setName(`小米云服务已登录，用户名：  ${get(settingsStore).user}`)
			.setDesc(desc)
			.addButton((button) => {
				return button
					.setButtonText('刷新Cookie')
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						const result = await this.externalLogin.startRefreshCookie();
						if (!result.success) {
							new Notice(`Minote Sync：${result.message}`);
						}
						this.display();
					});
			})
			.addButton((button) => {
				return button
					.setButtonText('注销')
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						await this.externalLogin.logout(true);
						this.display();
					});
			});
	}

	private notebookFolder(): void {
		new Setting(this.containerEl)
			.setName('笔记保存位置')
			.setDesc('请选择 Obsidian Vault 中小米笔记存放的位置')
			.addDropdown((dropdown) => {
				const files = (this.app.vault.adapter as any).files;
				const folders = pickBy(files, (val: any) => {
					return val.type === 'folder';
				});
				Object.keys(folders).forEach((val) => {
					dropdown.addOption(val, val);
				});

				return dropdown
					.setValue(get(settingsStore).noteLocation)
					.onChange(async (value) => {
						settingsStore.actions.setNoteLocationFolder(value);
					});
			});
	}

	private advancedSettings(): void {
		this.containerEl.createEl('hr');
		const advancedSettings = this.containerEl.createEl('details');
		advancedSettings.createEl('summary', {
			text: '高级设置'
		});

		new Setting(advancedSettings)
			.setName('小米云服务域名')
			.addDropdown((dropdown) => {
				const hosts = ['i.mi.com', 'eu.i.mi.com', 'us.i.mi.com', 'in.i.mi.com'];
				hosts.forEach((val) => {
					dropdown.addOption(val, val);
				});

				return dropdown
					.setValue(get(settingsStore).host)
					.onChange(async (value) => {
						settingsStore.actions.setHost(value);
					});
			});

		const detectedBrowser = this.externalLogin.detectBrowserPath();
		new Setting(advancedSettings)
			.setName('外部浏览器可执行文件')
			.setDesc(`留空时自动检测。当前检测到：${detectedBrowser || '未找到，请手动填写完整路径'}`)
			.addText((text) => {
				return text
					.setPlaceholder('例如：C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
					.setValue(get(settingsStore).browserPath)
					.onChange(async (value) => {
						settingsStore.actions.setBrowserPath(value.trim());
					});
			});

		new Setting(advancedSettings)
			.setName('外部浏览器配置目录')
			.setDesc('登录状态保存在这里，以便下次自动刷新 Cookie。默认目录位于用户主目录下，不属于 Vault。')
			.addText((text) => {
				return text
					.setPlaceholder(this.externalLogin.getProfileDir())
					.setValue(get(settingsStore).browserProfileDir)
					.onChange(async (value) => {
						settingsStore.actions.setBrowserProfileDir(value.trim());
					});
			});

		new Setting(advancedSettings)
			.setName('外部浏览器登录数据')
			.setDesc('删除用于自动登录的浏览器独立配置目录（不影响你自己的日常浏览器）')
			.addButton((button) => {
				return button
					.setButtonText('清除登录数据')
					.onClick(async () => {
						await this.externalLogin.clearBrowserProfile();
					});
			});

		new Setting(advancedSettings)
			.setName('本地调试')
			.addButton((button) => {
				return button
					.setButtonText('拷贝Settings')
					.setCta()
					.onClick(async () => {
						navigator.clipboard.writeText(JSON.stringify(get(settingsStore))).then(
							function () {
								new Notice('拷贝Settings到剪切板成功！');
							},
							function (error) {
								new Notice('拷贝Settings到剪切板失败！');
								console.error('[minote plugin] failed to copy settings to clipboard', error);
							}
						);
					});
			});
	}
}
