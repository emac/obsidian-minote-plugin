/**
 * @file 小米笔记 API 代理
 * @author Emac
 * @date 2025-01-05
 */
import { requestUrl, type RequestUrlParam } from 'obsidian';
import { get } from 'svelte/store';

import { t } from './i18n';
import { settingsStore } from './settings';

export default class MinoteApi {

	private getBaseUrl() {
		return `https://${get(settingsStore).host}`;
	}

	private getHeaders() {
		return {
			'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/73.0.3683.103 Safari/537.36',
			'Accept-Encoding': 'gzip, deflate, br',
			'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
			'Cookie': get(settingsStore).cookie
		};
	}

	private parseJsonResponse(resp: { status: number; text: string; json: any }, endpoint: string) {
		const host = get(settingsStore).host;
		if (resp.status >= 400) {
			throw new Error(t('errHttpStatus', { status: resp.status, host, endpoint }));
		}
		try {
			return resp.json;
		} catch {
			throw new Error(t('errNonJsonResponse', { host }));
		}
	}

	async fetchPage(syncTag = '') {
		const req: RequestUrlParam = {
			url: this.getBaseUrl() + `/note/full/page?ts=${Date.now()}&syncTag=${syncTag}&limit=200`,
			method: 'GET',
			headers: this.getHeaders(),
			throw: false
		};
		const resp = await requestUrl(req);
		return this.parseJsonResponse(resp, '/note/full/page');
	}

	async fetchNoteDetails(noteId: string) {
		const req: RequestUrlParam = {
			url: this.getBaseUrl() + `/note/note/${noteId}/?ts=${Date.now()}`,
			method: 'GET',
			headers: this.getHeaders(),
			throw: false
		};
		const resp = await requestUrl(req);
		return this.parseJsonResponse(resp, `/note/note/${noteId}`);
	}

	async fetchImage(fileId: string) {
		const req: RequestUrlParam = {
			url: this.getBaseUrl() + `/file/full?type=note_img&fileid=${fileId}`,
			method: 'GET',
			headers: this.getHeaders(),
			throw: false
		};
		const resp = await requestUrl(req);
		if (resp.status >= 400) {
			throw new Error(t('errImageDownload', { status: resp.status, host: get(settingsStore).host, fileId }));
		}
		return resp.arrayBuffer;
	}
}
