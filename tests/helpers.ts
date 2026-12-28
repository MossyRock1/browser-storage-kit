import { onTestFinished } from "vitest";
import { IndexedDBStorage } from "../src";

export interface User {
	id?: number;
	name: string;
	city?: string;
	age?: number;
	email?: string;
	tags?: string[];
	born?: Date;
	active?: boolean;
}

/** Creates a unique database name, the database is deleted after the test. */
export function createName(): string {
	const name = `test-${crypto.randomUUID()}`;
	onTestFinished(() => IndexedDBStorage.remove(name));

	return name;
}

/** Loads the class a second time, acts like another tab or the next visit. */
export async function openTab(): Promise<typeof IndexedDBStorage> {
	const path = `../src/indexedDB.ts?tab=${crypto.randomUUID()}`;
	const tab = await import(/* @vite-ignore */ path);

	return tab.IndexedDBStorage;
}

/** Opens a connection without the class, it blocks others until it's closed. */
export function openRaw(name: string, version?: number, upgrade?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const r = indexedDB.open(name, version);

		r.onupgradeneeded = () => upgrade?.(r.result);
		r.onerror = () => reject(r.error);
		r.onsuccess = () => {
			onTestFinished(() => r.result.close());
			resolve(r.result);
		};
	});
}

/** Names of all existing databases. */
export async function getDatabaseNames(): Promise<(string | undefined)[]> {
	return (await indexedDB.databases()).map((database) => database.name);
}
