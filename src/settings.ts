/**
 * @file 插件配置
 * @author Emac
 * @date 2025-01-05
 */
import { writable } from 'svelte/store';

import type MinotePlugin from 'main';
import type { SyncInfo } from './models';
import type { LocaleSetting } from './i18n';

export interface MinotePluginSettings {
	language: LocaleSetting;
	noteLocation: string;
	host: string;
	cookie: string;
	isCookieValid: boolean;
	user: string;
	lastTimeSynced: SyncInfo[];
	deleteRemovedNotes: boolean;
	skipEncryptedTrash: boolean;
	defaultFolderName: string;
}

const DEFAULT_SETTINGS: MinotePluginSettings = {
	language: 'auto',
	noteLocation: 'minote',
	host: "i.mi.com",
	cookie: '',
	isCookieValid: false,
	user: '',
	lastTimeSynced: [],
	deleteRemovedNotes: false,
	skipEncryptedTrash: true,
	defaultFolderName: '未分类',
};

const createSettingsStore = () => {
	const defaults = (): MinotePluginSettings => ({ ...DEFAULT_SETTINGS, lastTimeSynced: [] });
	const store = writable(defaults());

	let _plugin!: MinotePlugin;
	let pendingSave = Promise.resolve();

	const initialize = async (plugin: MinotePlugin): Promise<void> => {
		_plugin = plugin;

		const data = Object.assign(defaults(), await plugin.loadData());
		const settings: MinotePluginSettings = { ...data };
		store.set(settings);
	};

	store.subscribe((settings) => {
		if (_plugin) {
			const data = { ...settings };
			const plugin = _plugin;
			pendingSave = pendingSave.catch(() => {}).then(() => plugin.saveData(data));
			void pendingSave.catch((error) => {
				console.error('[minote plugin] failed to save settings', error);
			});
		}
	});

	const reset = () => {
		store.set(defaults());
		return pendingSave;
	};

	const setNoteLocationFolder = (value: string) => {
		store.update((state) => {
			state.noteLocation = value;
			return state;
		});
	};

	const setHost = (value: string) => {
		store.update((state) => {
			state.host = value;
			return state;
		});
	};

	const clearCookie = () => {
		store.update((state) => {
			state.cookie = '';
			state.isCookieValid = false;
			state.user = '';
			return state;
		});
	};

	const setCookie = (cookie: string) => {
		store.update((state) => {
			state.cookie = cookie;
			state.isCookieValid = true;
			return state;
		});
	};

	const setUser = (user: string) => {
		store.update((state) => {
			state.user = user;
			return state;
		});
	};

	const clearLastTimeSynced = () => {
		store.update((state) => {
			state.lastTimeSynced = [];
			return state;
		});
	};

	const setLastTimeSynced = (synced: SyncInfo[]) => {
		store.update((state) => {
			state.lastTimeSynced = synced;
			return state;
		});
	};

	const setDeleteRemovedNotes = (value: boolean) => {
		store.update((state) => {
			state.deleteRemovedNotes = value;
			return state;
		});
	};

	const setSkipEncryptedTrash = (value: boolean) => {
		store.update((state) => {
			state.skipEncryptedTrash = value;
			return state;
		});
	};

	const setLanguage = (value: LocaleSetting) => {
		store.update((state) => {
			state.language = value;
			return state;
		});
	};

	const setDefaultFolderName = (value: string) => {
		store.update((state) => {
			state.defaultFolderName = value;
			return state;
		});
	};

	return {
		subscribe: store.subscribe,
		initialize,
		actions: {
			reset,
			setLanguage,
			setNoteLocationFolder,
			setHost,
			clearCookie,
			setCookie,
			setUser,
			clearLastTimeSynced,
			setLastTimeSynced,
			setDeleteRemovedNotes,
			setSkipEncryptedTrash,
			setDefaultFolderName,
		}
	};
};

export const settingsStore = createSettingsStore()
