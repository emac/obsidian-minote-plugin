/**
 * @file 笔记同步引擎
 * @author Emac
 * @date 2025-01-05
 */
import { get } from 'svelte/store';

import { settingsStore } from './settings';
import FileManager from './fileManager';
import MinoteApi from './minoteApi';
import path from 'path';
import type { Note, Folder, SyncInfo, ImageInfo } from './models';

export default class NoteSyncer {
	private fileManager: FileManager;
	private minoteApi: MinoteApi;
	private notes: Note[] = [];
	private folders: Folder[] = [];
	private folderDict: Record<string, string> = {};
	private thisTimeSynced: SyncInfo[] = [];
	private lastSyncedFolders: Record<string, SyncInfo> = {};
	private lastSyncedNotes: Record<string, SyncInfo> = {};

	constructor(fileManager: FileManager, minoteApi: MinoteApi) {
		this.fileManager = fileManager;
		this.minoteApi = minoteApi;
	}

	public async sync(force = false) {
		this.clear();

		if (force) {
			settingsStore.actions.clearLastTimeSynced();
		}

		// 加载上次同步信息
		this.lastSyncedFolders= get(settingsStore).lastTimeSynced
			.filter(note => note.type === 'folder')
			.reduce((acc: Record<string, SyncInfo>, note: SyncInfo) => {
				acc[note.id] = note;
				return acc;
			}, {});
		this.lastSyncedNotes = get(settingsStore).lastTimeSynced
			.filter(note => note.type === 'note')
			.reduce((acc: Record<string, SyncInfo>, note: SyncInfo) => {
				acc[note.id] = note;
				return acc;
			}, {});

		await this.fetchNotesAndFolders();
		// 自愈：上次同步产生的重名路径会让多篇笔记互相覆盖。
		// 发现当前云端仍存在的重名记录时，把它们移出 lastSyncedNotes，
		// 本次同步会重新落盘并分配唯一路径。
		this.dropDuplicateLastSyncedNotes();
		await this.createFolders();
		const count = await this.syncNotes();

		// 更新上次同步信息
		settingsStore.actions.setLastTimeSynced(this.thisTimeSynced);

		return count;
	}



	private dropDuplicateLastSyncedNotes() {
		const currentIds = new Set(this.notes.map((note) => note.id));
		const pathOwners = new Map<string, string>();

		for (const [noteId, info] of Object.entries(this.lastSyncedNotes)) {
			if (!currentIds.has(noteId) || !info.relativePath) {
				continue;
			}

			const key = this.pathKey(info.relativePath);
			const owner = pathOwners.get(key);
			if (owner === undefined) {
				pathOwners.set(key, noteId);
				continue;
			}

			// 同一路径被多篇笔记占用：全部重新同步，让 syncNotes 重新分配唯一路径
			delete this.lastSyncedNotes[owner];
			delete this.lastSyncedNotes[noteId];
		}
	}

	private sanitizeTitle(raw: string): string {
		return raw
			.replace(/<[^>]+>/g, '')
			.replace(/[\\\/:*?"<>|\n]/g, '')
			.trim();
	}

	private truncateUtf8(value: string, maxBytes: number): string {
		if (Buffer.byteLength(value, 'utf8') <= maxBytes) {
			return value;
		}

		// 按 Unicode 码点二分查找，避免从代理对中间截断产生乱码
		const chars = Array.from(value);
		let low = 0;
		let high = chars.length;
		while (low < high) {
			const mid = Math.ceil((low + high) / 2);
			const candidate = chars.slice(0, mid).join('');
			if (Buffer.byteLength(candidate, 'utf8') <= maxBytes) {
				low = mid;
			} else {
				high = mid - 1;
			}
		}
		return chars.slice(0, low).join('');
	}

	private clear() {
		this.notes = [];
		this.folders = [];
		this.folderDict = {};
		this.thisTimeSynced = [];
	}

	private async fetchNotesAndFolders() {
		// 获取第一页
		let page = await this.minoteApi.fetchPage();
		while (true) {
			for (const entry of page.data.entries) {
				if (entry.type === 'note') {
					// 解析笔记
					let title = '';
					if (entry.extraInfo) {
						const extra = JSON.parse(entry.extraInfo);
						title = this.sanitizeTitle(extra.title || '');
					}
					if (!title) {
						// 无标题笔记：取正文首行生成文件名。
						// 先去掉HTML/非法字符再截断，避免文件名超过系统长度上限。
						const firstLine = this.sanitizeTitle(entry.snippet.split('\n')[0] || '');
						title = `${this.truncateUtf8(firstLine || '未命名笔记', 160)}_${entry.id}`;
					}
					// 再截断一次，保证最终标题不会因为超长导致保存失败
					title = this.truncateUtf8(title, 200);

					const note: Note = {
						id: entry.id,
						title,
						createDate: entry.createDate,
						modifyDate: entry.modifyDate,
						folderId: entry.folderId.toString(),
					};
					this.notes.push(note);
				}
			}

			for (const entry of page.data.folders) {
				if (entry.type === 'folder') {
					// 解析文件夹
					const folder: Folder = {
						id: entry.id.toString(),
						name: entry.subject,
						createDate: entry.createDate,
					};
					this.folders.push(folder);
				}
			}

			// 检查是否需要获取下一页
			if (page.data.lastPage) {
				break;
			}

			// 获取下一页
			page = await this.minoteApi.fetchPage(page.data.syncTag);
		}
	}

	private async createFolders() {
		// 添加默认文件夹
		this.folders.push({ id: '0', name: '未分类', createDate: Date.now() });

		for (const folder of this.folders) {
			// 更新文件夹字典
			this.folderDict[folder.id] = folder.name;

			// 如果上次曾同步过
			if (folder.id in this.lastSyncedFolders) {
				const oldFolderName = this.lastSyncedFolders[folder.id].name;
				if (folder.name !== oldFolderName) {
					// 重命名文件夹
					await this.fileManager.renameFolder(oldFolderName, folder.name);
					this.lastSyncedFolders[folder.id].name = folder.name;
					// 更新笔记路径
					for (const note of Object.values(this.lastSyncedNotes)) {
						if (note.relativePath && note.relativePath.startsWith(oldFolderName + path.sep)) {
							note.relativePath = note.relativePath.replace(oldFolderName, folder.name);
						}
					}
				}

				// 添加到已处理文件夹列表
				this.lastSyncedFolders[folder.id].syncTime = Date.now();
				this.thisTimeSynced.push(this.lastSyncedFolders[folder.id]);
				continue;
			}

			// 创建文件夹目录
			await this.fileManager.createFolder(folder.name, folder.createDate);

			// 添加到已处理文件夹列表
			this.thisTimeSynced.push({
				id: folder.id,
				type: 'folder',
				name: folder.name,
				relativePath: folder.name,
				syncTime: Date.now()
			});
		}
	}

	private async syncNotes() {
		let syncedCount = 0;
		const usedPaths = new Set<string>();
		const skippedPaths = new Set<string>();

		// 先规划：未修改的笔记保留原路径，修改/新增的笔记统一分配不冲突的路径
		const plans = this.notes.map((note) => {
			const previous = this.lastSyncedNotes[note.id] ?? null;
			const skip = !!previous && note.modifyDate <= previous.syncTime;
			return { note, previous, skip };
		});

		// 未修改笔记的路径先占位，防止新路径和它们冲突
		for (const plan of plans) {
			if (plan.skip && plan.previous?.relativePath) {
				const key = this.pathKey(plan.previous.relativePath);
				usedPaths.add(key);
				skippedPaths.add(key);
			}
		}

		for (const plan of plans) {
			const note = plan.note;
			const previous = plan.previous;

			if (plan.skip) {
				this.thisTimeSynced.push(previous as SyncInfo);
				continue;
			}

			try {
				// 文件夹可能已被云端删除（folderId 在文件夹列表中不存在），
				// 这种笔记统一回退到「未分类」目录，避免路径拼接失败。
				const folderName = this.folderDict[note.folderId] || '未分类';
				const folderPath = folderName;

				// 删除旧笔记。若该路径已由其他未修改笔记占用则保留，避免误删。
				if (previous?.relativePath && !skippedPaths.has(this.pathKey(previous.relativePath))) {
					await this.fileManager.deleteFile(previous.relativePath);
				}

				// 获取笔记内容
				const noteDetails = await this.minoteApi.fetchNoteDetails(note.id);

				// 处理图片
				const imgDict: Record<string, string> = {};
				const downloadPromises: Promise<void>[] = [];

				if (noteDetails.data.entry.setting?.data) {
					const images: ImageInfo[] = [];
					for (const img of noteDetails.data.entry.setting.data) {
						const fileId = img.fileId;
						const fileType = img.mimeType.replace('image/', '');
						images.push({ fileId, fileType });
						imgDict[fileId] = fileType;
					}

					// 创建图片目录
					const imgDir = path.join(folderPath, 'img');
					await this.fileManager.createFolder(imgDir, Date.now());

					// 并行下载图片
					for (const img of images) {
						const imgPath = path.join(imgDir, `${img.fileId}.${img.fileType}`);
						downloadPromises.push(this.downloadImage(img.fileId, imgPath));
					}
				}

				// 等待所有图片下载完成
				await Promise.all(downloadPromises);

				// 转换内容
				let content = noteDetails.data.entry.content;

				// 规则1: 移除<text>标签
				content = content.replace(/<text[^>]*>(.*?)<\/text>/g, '$1');

				// 规则2: 转换background标签
				content = content.replace(
					/<background color="#([^"]*)">(.*?)<\/background>/g,
					'<span style="background-color: #$1">$2</span>'
				);

				// 规则3: 转换图片行 (☺格式)
				content = content.replace(/☺\s+([^<]+)(<0\/><\/>)?/gm, (match: any, fileId: any) => {
					return fileId in imgDict ? `![](img/${fileId}.${imgDict[fileId]})` : match;
				});

				// 规则4: 转换图片行 (<img>格式)
				content = content.replace(
					/<img fileid="([^"]+)" imgshow="0" imgdes="" \/>/g, (match: any, fileId: any) => {
						return fileId in imgDict ? `![](img/${fileId}.${imgDict[fileId]})` : match;
					}
				);

				// 规则5: 移除<new-format/>标签
				content = content.replace(/<new-format\/>/g, '');

				// 保存转换后的内容（重名时自动追加笔记ID）
				const notePath = this.getUniqueNotePath(folderPath, note.title, note.id, usedPaths);
				await this.fileManager.saveFile(notePath, content, note.createDate, note.modifyDate);

				syncedCount++;
				// 添加到已处理笔记列表
				this.thisTimeSynced.push({
					id: note.id,
					type: 'note',
					name: note.title,
					relativePath: notePath,
					syncTime: note.modifyDate
				});
			} catch (err) {
				console.error('[minote plugin] sync MI note error: ', note, err);
				continue;
			}
		}

		return syncedCount
	}

	private getUniqueNotePath(folderPath: string, title: string, noteId: string, usedPaths: Set<string>): string {
		const stem = title || '未命名笔记';
		let candidate = path.join(folderPath, `${stem}.md`);
		if (!usedPaths.has(this.pathKey(candidate))) {
			usedPaths.add(this.pathKey(candidate));
			return candidate;
		}

		// 重名时追加笔记 ID，仍冲突则继续追加序号
		candidate = path.join(folderPath, `${stem}_${noteId}.md`);
		let index = 2;
		while (usedPaths.has(this.pathKey(candidate))) {
			candidate = path.join(folderPath, `${stem}_${noteId}_${index}.md`);
			index++;
		}
		usedPaths.add(this.pathKey(candidate));
		return candidate;
	}

	private pathKey(filePath: string): string {
		return filePath
			.replace(/\\/g, '/')
			.normalize('NFC')
			.toLowerCase();
	}

	private async downloadImage(fileId: string, imgPath: string) {
		if (await this.fileManager.exists(imgPath)) {
			return;
		}

		const imgBinary = await this.minoteApi.fetchImage(fileId);
		await this.fileManager.saveBinaryFile(imgPath, imgBinary);
	}
}
