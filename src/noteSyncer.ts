/**
 * @file 笔记同步引擎
 * @author Emac
 * @date 2025-01-05
 */
import { get } from 'svelte/store';

import { t } from './i18n';
import { settingsStore } from './settings';
import FileManager from './fileManager';
import MinoteApi from './minoteApi';
import path from 'path';
import type { Note, Folder, SyncInfo, ImageInfo, SyncResult } from './models';

export default class NoteSyncer {
	private fileManager: FileManager;
	private minoteApi: MinoteApi;
	private notes: Note[] = [];
	private folders: Folder[] = [];
	private folderDict: Record<string, string> = {};
	private thisTimeSynced: SyncInfo[] = [];
	private lastSyncedFolders: Record<string, SyncInfo> = {};
	private lastSyncedNotes: Record<string, SyncInfo> = {};
	private skippedEncryptedNoteIds: Set<string> = new Set();

	constructor(fileManager: FileManager, minoteApi: MinoteApi) {
		this.fileManager = fileManager;
		this.minoteApi = minoteApi;
	}

	private isEncryptedTrashText(text?: string | null): boolean {
		if (!text) {
			return false;
		}
		const cleaned = text
			.replace(/<new-format\/>/g, '')
			.replace(/<[^>]+>/g, '')
			.trim();
		return cleaned.startsWith('ARESEx');
	}

	private getDefaultFolderName(): string {
		const raw = get(settingsStore).defaultFolderName || '';
		const sanitized = raw.replace(/[\\\/:*?"<>|\n\r]/g, '').trim();
		return sanitized || '未分类';
	}

	public async sync(force = false): Promise<SyncResult> {
		this.clear();

		// Carica lo snapshot precedente prima del fetch per preservare il tracking su force-sync o errori
		const previousSynced = get(settingsStore).lastTimeSynced;
		this.lastSyncedFolders = previousSynced
			.filter(item => item.type === 'folder')
			.reduce((acc: Record<string, SyncInfo>, item: SyncInfo) => {
				acc[item.id] = { ...item };
				return acc;
			}, {});
		this.lastSyncedNotes = previousSynced
			.filter(item => item.type === 'note')
			.reduce((acc: Record<string, SyncInfo>, item: SyncInfo) => {
				acc[item.id] = { ...item };
				return acc;
			}, {});

		await this.fetchNotesAndFolders();
		await this.createFolders();
		const result = await this.syncNotes(force);

		// Aggiorna lo snapshot di sincronizzazione
		settingsStore.actions.setLastTimeSynced(this.thisTimeSynced);

		return result;
	}

	private clear() {
		this.notes = [];
		this.folders = [];
		this.folderDict = {};
		this.thisTimeSynced = [];
		this.skippedEncryptedNoteIds.clear();
	}

	private async fetchNotesAndFolders() {
		const skipEncryptedTrash = get(settingsStore).skipEncryptedTrash;
		// Prima pagina
		let page = await this.minoteApi.fetchPage();
		while (true) {
			if (!page || !page.data || !Array.isArray(page.data.entries)) {
				throw new Error(t('errInvalidCloudResponse'));
			}

			for (const entry of page.data.entries) {
				if (entry.type === 'note') {
					let title = '';
					if (entry.extraInfo) {
						try {
							const extra = JSON.parse(entry.extraInfo);
							title = extra.title || '';
						} catch {
							title = '';
						}
					}
					if (!title) {
						const snippet = typeof entry.snippet === 'string' ? entry.snippet : '';
						title = snippet.split('\n')[0] + `_${entry.id}`;
					}
					// Rimuove tag HTML dal titolo
					title = title.replace(/<[^>]+>/g, '');
					// Rimuove caratteri illegali \/:*?"<>| e interruzioni di riga
					title = title.replace(/[\\\/:*?"<>|\n\r]/g, '');

					if (skipEncryptedTrash && (this.isEncryptedTrashText(entry.snippet) || this.isEncryptedTrashText(title))) {
						this.skippedEncryptedNoteIds.add(entry.id);
						continue;
					}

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

			if (Array.isArray(page.data.folders)) {
				for (const entry of page.data.folders) {
					if (entry.type === 'folder') {
						const folderName = String(entry.subject || '').replace(/[\\\/:*?"<>|\n\r]/g, '').trim();
						if (!folderName) {
							continue;
						}
						const folder: Folder = {
							id: entry.id.toString(),
							name: folderName,
							createDate: entry.createDate,
						};
						this.folders.push(folder);
					}
				}
			}

			if (page.data.lastPage) {
				break;
			}

			// Pagina successiva
			page = await this.minoteApi.fetchPage(page.data.syncTag);
		}
	}

	private async createFolders() {
		// Cartella predefinita personalizzabile (sostituisce "未分类")
		this.folders.push({ id: '0', name: this.getDefaultFolderName(), createDate: Date.now() });

		for (const folder of this.folders) {
			this.folderDict[folder.id] = folder.name;

			if (folder.id in this.lastSyncedFolders) {
				const oldFolderName = this.lastSyncedFolders[folder.id].name;
				if (folder.name !== oldFolderName) {
					await this.fileManager.renameFolder(oldFolderName, folder.name);
					this.lastSyncedFolders[folder.id].name = folder.name;
					// Aggiorna i percorsi delle note già tracciate
					for (const noteId of Object.keys(this.lastSyncedNotes)) {
						const note = this.lastSyncedNotes[noteId];
						if (
							note.relativePath &&
							(note.relativePath.startsWith(oldFolderName + path.sep) ||
								note.relativePath.startsWith(oldFolderName + '/'))
						) {
							note.relativePath = folder.name + note.relativePath.slice(oldFolderName.length);
						}
					}
				}

				this.lastSyncedFolders[folder.id].syncTime = Date.now();
				this.thisTimeSynced.push(this.lastSyncedFolders[folder.id]);
				continue;
			}

			await this.fileManager.createFolder(folder.name, folder.createDate);

			this.thisTimeSynced.push({
				id: folder.id,
				type: 'folder',
				name: folder.name,
				relativePath: folder.name,
				syncTime: Date.now()
			});
		}
	}

	private async syncNotes(force: boolean): Promise<SyncResult> {
		const { deleteRemovedNotes, skipEncryptedTrash } = get(settingsStore);
		let syncedCount = 0;
		let deletedCount = 0;
		let skippedEncryptedCount = this.skippedEncryptedNoteIds.size;
		const handledDeleteIds = new Set<string>();

		for (const note of this.notes) {
			try {
				const folderName = this.folderDict[note.folderId] || this.folderDict['0'] || this.getDefaultFolderName();
				const folderPath = folderName;
				const notePath = path.join(folderPath, `${note.title}.md`);

				// Salta le note non modificate (salvo force-sync o cambio percorso)
				if (
					!force &&
					note.id in this.lastSyncedNotes &&
					note.modifyDate <= this.lastSyncedNotes[note.id].syncTime &&
					this.lastSyncedNotes[note.id].relativePath === notePath
				) {
					this.thisTimeSynced.push(this.lastSyncedNotes[note.id]);
					continue;
				}

				// Recupera i dettagli della nota PRIMA di rimuovere eventuali copie locali
				const noteDetails = await this.minoteApi.fetchNoteDetails(note.id);
				let content: string = noteDetails?.data?.entry?.content ?? '';

				// Controllo anti-cestino cifrato (ARESEx...) sul contenuto completo
				if (skipEncryptedTrash && this.isEncryptedTrashText(content)) {
					skippedEncryptedCount++;
					this.skippedEncryptedNoteIds.add(note.id);
					if (note.id in this.lastSyncedNotes) {
						const removedOld = await this.fileManager.deleteFile(this.lastSyncedNotes[note.id].relativePath);
						if (removedOld) {
							deletedCount++;
						}
						handledDeleteIds.add(note.id);
					}
					if (await this.fileManager.exists(notePath)) {
						const removedPath = await this.fileManager.deleteFile(notePath);
						if (removedPath) {
							deletedCount++;
						}
					}
					continue;
				}

				// Gestione immagini
				const imgDict: Record<string, string> = {};
				const downloadPromises: Promise<void>[] = [];

				if (noteDetails?.data?.entry?.setting?.data) {
					const images: ImageInfo[] = [];
					for (const img of noteDetails.data.entry.setting.data) {
						const fileId = img.fileId;
						const fileType = img.mimeType.replace('image/', '');
						images.push({ fileId, fileType });
						imgDict[fileId] = fileType;
					}

					const imgDir = path.join(folderPath, 'img');
					await this.fileManager.createFolder(imgDir, Date.now());

					for (const img of images) {
						const imgPath = path.join(imgDir, `${img.fileId}.${img.fileType}`);
						downloadPromises.push(this.downloadImage(img.fileId, imgPath));
					}
				}

				await Promise.all(downloadPromises);

				// Regola 1: rimuove tag <text>
				content = content.replace(/<text[^>]*>(.*?)<\/text>/g, '$1');

				// Regola 2: converte tag background
				content = content.replace(
					/<background color="#([^"]*)">(.*?)<\/background>/g,
					'<span style="background-color: #$1">$2</span>'
				);

				// Regola 3: converte immagini (formato ☺)
				content = content.replace(/☺\s+([^<]+)(<0\/><\/>)?/gm, (match: string, fileId: string) => {
					return fileId in imgDict ? `![](img/${fileId}.${imgDict[fileId]})` : match;
				});

				// Regola 4: converte immagini (formato <img>)
				content = content.replace(
					/<img fileid="([^"]+)" imgshow="0" imgdes="" \/>/g, (match: string, fileId: string) => {
						return fileId in imgDict ? `![](img/${fileId}.${imgDict[fileId]})` : match;
					}
				);

				// Regola 5: rimuove tag <new-format/>
				content = content.replace(/<new-format\/>/g, '');

				// Rimuove il vecchio file se titolo o cartella sono cambiati
				if (note.id in this.lastSyncedNotes && this.lastSyncedNotes[note.id].relativePath !== notePath) {
					await this.fileManager.deleteFile(this.lastSyncedNotes[note.id].relativePath);
				}

				await this.fileManager.saveFile(notePath, content, note.createDate, note.modifyDate);

				syncedCount++;
				this.thisTimeSynced.push({
					id: note.id,
					type: 'note',
					name: note.title,
					relativePath: notePath,
					syncTime: note.modifyDate
				});
			} catch (err) {
				console.error('[minote plugin] errore sincronizzazione nota:', note, err);
				if (note.id in this.lastSyncedNotes) {
					this.thisTimeSynced.push(this.lastSyncedNotes[note.id]);
				}
				continue;
			}
		}

		// Eliminazione dal Vault delle note rimosse dal cloud o filtrate come cestino cifrato
		const activeNoteIds = new Set(this.notes.map((n) => n.id));
		for (const noteId of Object.keys(this.lastSyncedNotes)) {
			if (handledDeleteIds.has(noteId)) {
				continue;
			}
			const prevInfo = this.lastSyncedNotes[noteId];
			const isSkippedEncrypted = this.skippedEncryptedNoteIds.has(noteId);
			const isRemovedFromCloud = !activeNoteIds.has(noteId);

			if ((isSkippedEncrypted && skipEncryptedTrash) || (isRemovedFromCloud && deleteRemovedNotes)) {
				try {
					const removed = await this.fileManager.deleteFile(prevInfo.relativePath);
					if (removed) {
						deletedCount++;
					}
				} catch (err) {
					console.error('[minote plugin] errore eliminazione file rimosso:', prevInfo, err);
				}
			}
		}

		return { syncedCount, deletedCount, skippedEncryptedCount };
	}

	private async downloadImage(fileId: string, imgPath: string) {
		if (await this.fileManager.exists(imgPath)) {
			return;
		}

		const imgBinary = await this.minoteApi.fetchImage(fileId);
		await this.fileManager.saveBinaryFile(imgPath, imgBinary);
	}
}
