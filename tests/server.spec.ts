import { expect, test } from "vitest";
import { IndexedDBStorage, WebStorage } from "../src";

// runs in Node: importing the package must not break server-side rendering

test("there is no browser", () => {
	expect(typeof window).toBe("undefined");
	expect(typeof indexedDB).toBe("undefined");
});

test("WebStorage does nothing", () => {
	WebStorage.local.set("key", 1);
	WebStorage.session.remove("key");

	expect(WebStorage.local.get("key")).toBeUndefined();
	expect(WebStorage.local.exists("key")).toBe(false);
});

test("IndexedDBStorage can be created, but not accessed", async () => {
	const db = IndexedDBStorage.create<{ users: { id: number } }>({
		name: "app",
		stores: { users: {} },
	});

	await expect(db.store("users").getAll()).rejects.toThrow("indexedDB is not defined");
	await expect(db.close()).resolves.toBeUndefined();
});
