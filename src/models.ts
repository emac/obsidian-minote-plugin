/**
 * @file 同步模型
 * @author Emac
 * @date 2025-01-05
 */
export interface Note {
	id: string;
	title: string;
	createDate: number;
	modifyDate: number;
	folderId: string;
}

export interface Folder {
	id: string;
	name: string;
	createDate: number;
}

export interface ImageInfo {
	fileId: string;
	fileType: string;
}

export interface SyncInfo {
	id: string;
	type: string;
	name: string;
	relativePath: string;
	syncTime: number;
}

export interface SyncResult {
	syncedCount: number;
	deletedCount: number;
	skippedEncryptedCount: number;
}
