/**
 * @file 插件配置
 * @author Minote Sync External (forked from Emac Shen's minote-sync)
 */
import { writable } from 'svelte/store';

import MinotePlugin from 'main';
import type { SyncInfo } from './models';

export interface MinotePluginSettings {
	noteLocation: string;
	host: string;
	cookie: string;
	isCookieValid: boolean;
	user: string;
	lastTimeSynced: SyncInfo[];
	// 外部浏览器登录
	browserPath: string;
	browserProfileDir: string;
};

const DEFAULT_SETTINGS: MinotePluginSettings = {
	noteLocation: 'minote',
	host: 'i.mi.com',
	cookie: '',
	isCookieValid: false,
	user: '',
	lastTimeSynced: [],
	browserPath: '',
	browserProfileDir: '',
};

const createSettingsStore = () => {
	const store = writable(DEFAULT_SETTINGS as MinotePluginSettings);

	let _plugin!: MinotePlugin;

	const initialize = async (plugin: MinotePlugin): Promise<void> => {
		_plugin = plugin;

		const data = Object.assign({}, DEFAULT_SETTINGS, await plugin.loadData());
		const settings: MinotePluginSettings = { ...data };
		store.set(settings);
	};

	store.subscribe(async (settings) => {
		if (_plugin) {
			const data = { ...settings };
			await _plugin.saveData(data);
		}
	});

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

	const setBrowserPath = (value: string) => {
		store.update((state) => {
			state.browserPath = value;
			return state;
		});
	};

	const setBrowserProfileDir = (value: string) => {
		store.update((state) => {
			state.browserProfileDir = value;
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

	return {
		subscribe: store.subscribe,
		initialize,
		actions: {
			setNoteLocationFolder,
			setHost,
			clearCookie,
			setCookie,
			setUser,
			setBrowserPath,
			setBrowserProfileDir,
			clearLastTimeSynced,
			setLastTimeSynced,
		}
	}
};

export const settingsStore = createSettingsStore()
