/**
 * @file 插件配置页面
 * @author Emac
 * @date 2025-01-05
 */
import { PluginSettingTab, Setting, Notice, Platform, TFolder } from 'obsidian';
import type { App } from 'obsidian';
import { get } from 'svelte/store';

import type MinotePlugin from 'main';
import { LANGUAGE_OPTIONS, t, type LocaleSetting } from './i18n';
import { settingsStore } from './settings';
import MinoteLoginModel from './components/minoteLoginModel';
import MinoteLogoutModel from './components/minoteLogoutModel';
import MinoteRefreshCookieModel from './components/minoteRefreshCookieModel';

export class MinoteSettingTab extends PluginSettingTab {
	plugin: MinotePlugin;

	constructor(app: App, plugin: MinotePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(advancedOpen = false): void {
		const { containerEl } = this;
		containerEl.empty();

		this.languageSetting(advancedOpen);

		const isCookieValid = get(settingsStore).isCookieValid;
		if (Platform.isDesktopApp) {
			if (isCookieValid) {
				this.showLogout();
			} else {
				this.showLogin();
			}
		}

		this.cloudHost();
		this.notebookFolder();
		this.syncOptions();
		this.advancedSettings(advancedOpen);
	}

	private languageSetting(advancedOpen: boolean): void {
		new Setting(this.containerEl)
			.setName(t('settingLanguageName'))
			.setDesc(t('settingLanguageDesc'))
			.addDropdown((dropdown) => {
				LANGUAGE_OPTIONS.forEach((opt) => {
					const label = opt.code === 'auto' ? t('languageAuto') : opt.label;
					dropdown.addOption(opt.code, label);
				});

				return dropdown
					.setValue(get(settingsStore).language || 'auto')
					.onChange((value) => {
						settingsStore.actions.setLanguage(value as LocaleSetting);
						this.plugin.refreshUiLocale();
						this.display(advancedOpen);
					});
			});
	}

	private showLogin(): void {
		new Setting(this.containerEl)
			.setName(t('settingLoginName'))
			.setDesc(t('settingLoginDesc'))
			.addButton((button) => {
				return button
					.setButtonText(t('btnLogin'))
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						const loginModel = new MinoteLoginModel(this);
						await loginModel.doLogin();
						this.display();
					});
			});
	}

	private showLogout(): void {
		const desc = createFragment((frag) => {
			frag.appendText(t('settingLoggedInDesc1'));
			frag.createEl('br');
			frag.appendText(t('settingLoggedInDesc2'));
		});

		new Setting(this.containerEl)
			.setName(t('settingLoggedInName', { user: get(settingsStore).user || t('defaultUserLabel') }))
			.setDesc(desc)
			.addButton((button) => {
				return button
					.setButtonText(t('btnRefreshCookie'))
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						const refreshCookieModel = new MinoteRefreshCookieModel(this);
						await refreshCookieModel.doRefreshCookie();
						this.display();
					});
			})
			.addButton((button) => {
				return button
					.setButtonText(t('btnLogout'))
					.setCta()
					.onClick(async () => {
						button.setDisabled(true);
						const logoutModel = new MinoteLogoutModel(this);
						await logoutModel.doLogout();
						this.display();
					});
			});
	}

	private cloudHost(): void {
		new Setting(this.containerEl)
			.setName(t('settingHostName'))
			.setDesc(t('settingHostDesc'))
			.addDropdown((dropdown) => {
				const hosts = ['i.mi.com', 'us.i.mi.com', 'eu.i.mi.com', 'in.i.mi.com'];
				const currentHost = get(settingsStore).host;
				if (currentHost && hosts.indexOf(currentHost) === -1) {
					dropdown.addOption(currentHost, currentHost);
				}
				hosts.forEach((val) => {
					dropdown.addOption(val, val);
				});

				return dropdown
					.setValue(currentHost)
					.onChange((value) => {
						settingsStore.actions.setHost(value);
					});
			});
	}

	private notebookFolder(): void {
		new Setting(this.containerEl)
			.setName(t('settingFolderName'))
			.setDesc(t('settingFolderDesc'))
			.addDropdown((dropdown) => {
				const folderPaths = this.app.vault
					.getAllLoadedFiles()
					.filter((file): file is TFolder => file instanceof TFolder)
					.map((folder) => folder.path)
					.filter((folderPath) => folderPath && folderPath !== '/')
					.sort((a, b) => a.localeCompare(b));

				const currentValue = get(settingsStore).noteLocation;
				if (currentValue && folderPaths.indexOf(currentValue) === -1) {
					dropdown.addOption(currentValue, currentValue);
				}

				folderPaths.forEach((folderPath) => {
					dropdown.addOption(folderPath, folderPath);
				});

				return dropdown
					.setValue(currentValue)
					.onChange((value) => {
						settingsStore.actions.setNoteLocationFolder(value);
					});
			});
	}

	private syncOptions(): void {
		new Setting(this.containerEl)
			.setName(t('settingDeleteRemovedName'))
			.setDesc(t('settingDeleteRemovedDesc'))
			.addToggle((toggle) =>
				toggle
					.setValue(get(settingsStore).deleteRemovedNotes)
					.onChange((value) => {
						settingsStore.actions.setDeleteRemovedNotes(value);
					})
			);

		new Setting(this.containerEl)
			.setName(t('settingSkipEncryptedName'))
			.setDesc(t('settingSkipEncryptedDesc'))
			.addToggle((toggle) =>
				toggle
					.setValue(get(settingsStore).skipEncryptedTrash)
					.onChange((value) => {
						settingsStore.actions.setSkipEncryptedTrash(value);
					})
			);

		new Setting(this.containerEl)
			.setName(t('settingDefaultFolderName'))
			.setDesc(t('settingDefaultFolderDesc'))
			.addText((text) =>
				text
					.setPlaceholder(t('settingDefaultFolderPlaceholder'))
					.setValue(get(settingsStore).defaultFolderName)
					.onChange((value) => {
						settingsStore.actions.setDefaultFolderName(value);
					})
			);
	}

	private advancedSettings(open: boolean): void {
		this.containerEl.createEl('hr');
		const advancedSettings = this.containerEl.createEl('details');
		advancedSettings.open = open;
		advancedSettings.createEl('summary', {
			text: t('advancedSettingsSummary')
		});

		let manualCookieValue = '';
		new Setting(advancedSettings)
			.setName(t('settingManualCookieName'))
			.setDesc(t('settingManualCookieDesc'))
			.addText((text) => {
				text.inputEl.type = 'password';
				text.setPlaceholder(t('settingManualCookiePlaceholder'))
					.onChange((value) => {
						manualCookieValue = value;
					});
				return text;
			})
			.addButton((button) =>
				button
					.setButtonText(t('btnSaveCookie'))
					.setCta()
					.onClick(() => {
						const cleaned = manualCookieValue.replace(/[\r\n]+/g, ' ').trim();
						if (!cleaned || cleaned.indexOf('serviceToken=') === -1) {
							new Notice(t('noticeInvalidCookie'));
							return;
						}
						settingsStore.actions.setCookie(cleaned);
						if (!get(settingsStore).user) {
							settingsStore.actions.setUser(t('defaultUserLabel'));
						}
						new Notice(t('noticeCookieSaved'));
						this.display(true);
					})
			);

		new Setting(advancedSettings)
			.setName(t('settingDebugName'))
			.addButton((button) => {
				return button
					.setButtonText(t('btnCopySettings'))
					.setCta()
					.onClick(async () => {
						const current = get(settingsStore);
						const redacted = {
							...current,
							cookie: current.cookie ? '[REDACTED]' : '',
						};
						navigator.clipboard.writeText(JSON.stringify(redacted, null, 2)).then(
							function () {
								new Notice(t('noticeCopySettingsOk'));
							},
							function (error) {
								new Notice(t('noticeCopySettingsFail'));
								console.error('[minote plugin] failed to copy settings to clipboard', error);
							}
						);
					});
			})
			.addButton((button) => {
				button
					.setButtonText(t('btnResetSettings'))
					.setWarning()
					.onClick(async () => {
						button.setDisabled(true);
						try {
							if (!(await this.plugin.resetSettings())) {
								button.setDisabled(false);
								new Notice(t('noticeResetWhileSyncing'));
								return;
							}
							new Notice(t('noticeResetOk'));
						} catch {
							new Notice(t('noticeResetSaveFail'));
						}
						if (advancedSettings.isConnected) {
							this.display(true);
						}
					});
			});
	}
}
