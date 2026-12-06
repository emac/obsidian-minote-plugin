/**
 * @file 插件配置
 * @author Emac
 * @date 2025-01-05
 */
import { writable } from 'svelte/store';

import MinotePlugin from 'main';
import type { SyncInfo } from './models';

interface MinotePluginSettings {
	noteLocation: string;
	host: string;
	cookie: string;
	isCookieValid: boolean;
	user: string;
	lastTimeSynced: SyncInfo[];
};

const DEFAULT_SETTINGS: MinotePluginSettings = {
	noteLocation: 'minote',
	host: "i.mi.com",
	cookie: '',
	isCookieValid: false,
	user: '',
	lastTimeSynced: [],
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

	return {
		subscribe: store.subscribe,
		initialize,
		actions: {
			reset,
			setNoteLocationFolder,
			setHost,
			clearCookie,
			setCookie,
			setUser,			
			clearLastTimeSynced,
			setLastTimeSynced,
		}
	}
};

export const settingsStore = createSettingsStore()
