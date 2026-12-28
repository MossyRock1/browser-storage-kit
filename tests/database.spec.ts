import { describe, expect, onTestFinished, test, vi } from "vitest";
import { IndexedDBStorage } from "../src";
import { createName, getDatabaseNames, openRaw, openTab, type User } from "./helpers";

function createDatabase(name = createName()) {
	return IndexedDBStorage.create<{ users: User }>({ name, stores: { users: {} } });
}

describe("create", () => {
	test("only creates the database upon first access", async () => {
		const name = createName();
		const db = createDatabase(name);
		expect(await getDatabaseNames()).not.toContain(name);

		await db.store("users").getAll();
		expect(await getDatabaseNames()).toContain(name);
	});

	test("throws if the name is taken", () => {
		const name = createName();
		createDatabase(name);

		expect(() => createDatabase(name)).toThrow(`Database "${name}" already exists`);
	});

	test("keeps databases apart", async () => {
		const [a, b] = [createDatabase(), createDatabase()];
		await a.store("users").set({ name: "Ana" });

		expect(await b.store("users").getAll()).toEqual([]);
	});

	test("works without any stores", async () => {
		const db = IndexedDBStorage.create({ name: createName(), stores: {} });

		expect((await db.open()).objectStoreNames).toHaveLength(0);
	});
});

describe("database and store", () => {
	test("returns the created database", () => {
		const name = createName();

		expect(createDatabase(name)).toBe(IndexedDBStorage.database(name));
	});

	test("throws for unknown names", () => {
		const db = createDatabase();

		expect(() => IndexedDBStorage.database("nope")).toThrow('"nope" could not be found');
		expect(() => db.store("nope" as "users")).toThrow('Store "nope"');
		// exists on every object, but isn't a store
		expect(() => db.store("toString" as "users")).toThrow('Store "toString"');
	});
});

describe("open", () => {
	test("shares a single connection", async () => {
		const open = vi.spyOn(indexedDB, "open");
		onTestFinished(() => open.mockRestore());
		const db = createDatabase();
		const [a, b] = await Promise.all([db.open(), db.open(), db.store("users").getAll()]);

		expect(a).toBe(b);
		expect(open).toHaveBeenCalledOnce();
	});

	test("tries again after a failed attempt", async () => {
		const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
			throw new Error("no access");
		});
		onTestFinished(() => open.mockRestore());
		const users = createDatabase().store("users");

		await expect(users.getAll()).rejects.toThrow("no access");
		expect(await users.getAll()).toEqual([]);
	});

	test("reconnects if the browser closes the connection", async () => {
		const db = createDatabase();
		const connection = await db.open();
		// happens if the user clears the browser data
		connection.close();
		connection.dispatchEvent(new Event("close"));

		expect(await db.store("users").set({ name: "Ana" })).toBe(1);
	});
});

describe("close", () => {
	test("opens again upon the next access", async () => {
		const db = createDatabase();
		await db.store("users").set({ name: "Ana" });
		const before = await db.open();
		await db.close();

		expect(await db.store("users").getAll()).toHaveLength(1);
		expect(await db.open()).not.toBe(before);
	});

	test("can be called without a connection and multiple times", async () => {
		const db = createDatabase();
		await db.close();
		await db.open();
		await Promise.all([db.close(), db.close()]);

		await expect(db.close()).resolves.toBeUndefined();
	});

	test("finishes a write that has already started", async () => {
		const db = createDatabase();
		const saving = db.store("users").set({ name: "Ana" });
		await db.close();

		expect(await saving).toBe(1);
		expect(await db.store("users").getAll()).toHaveLength(1);
	});

	test("ignores a connection that failed to open", async () => {
		const open = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
			throw new Error("no access");
		});
		onTestFinished(() => open.mockRestore());
		const db = createDatabase();
		const opening = expect(db.open()).rejects.toThrow("no access");

		await expect(db.close()).resolves.toBeUndefined();
		await opening;
	});
});

describe("remove a created database", () => {
	test("deletes all records and creates it again upon the next access", async () => {
		const name = createName();
		const db = createDatabase(name);

		for (let i = 0; i < 2; i++) {
			await db.store("users").set({ name: "Ana" });
			await db.remove();
			expect(await getDatabaseNames()).not.toContain(name);
			expect(await db.store("users").getAll()).toEqual([]);
		}
	});

	test("keeps its name", async () => {
		const name = createName();
		const db = createDatabase(name);
		await db.remove();

		expect(IndexedDBStorage.database(name)).toBe(db);
		expect(() => createDatabase(name)).toThrow("already exists");
	});

	test("finishes a write that has already started", async () => {
		const db = createDatabase();
		const saving = db.store("users").set({ name: "Ana" });
		await db.remove();

		expect(await saving).toBe(1);
		expect(await db.store("users").getAll()).toEqual([]);
	});
});

describe("remove", () => {
	test("deletes the database and frees its name", async () => {
		const name = createName();
		await createDatabase(name).store("users").set({ name: "Ana" });
		await IndexedDBStorage.remove(name);

		expect(await getDatabaseNames()).not.toContain(name);
		expect(() => IndexedDBStorage.database(name)).toThrow("could not be found");
		expect(await createDatabase(name).store("users").getAll()).toEqual([]);
	});

	test("ignores unknown names", async () => {
		await expect(IndexedDBStorage.remove(createName())).resolves.toBeUndefined();
	});

	test("deletes a database that wasn't created by the class", async () => {
		const name = createName();
		(await openRaw(name)).close();
		await IndexedDBStorage.remove(name);

		expect(await getDatabaseNames()).not.toContain(name);
	});

	test("finishes a write that has already started", async () => {
		const name = createName();
		const saving = createDatabase(name).store("users").set({ name: "Ana" });
		await IndexedDBStorage.remove(name);

		expect(await saving).toBe(1);
		expect(await getDatabaseNames()).not.toContain(name);
	});

	test("isn't blocked by another tab", async () => {
		const name = createName();
		const tab = await openTab();
		const other = tab.create<{ users: User }>({ name, stores: { users: {} } });
		await other.store("users").set({ name: "Ana" });
		await IndexedDBStorage.remove(name);

		// the other tab starts again with an empty database
		expect(await other.store("users").getAll()).toEqual([]);
	});

	test("warns if a foreign connection blocks, continues once it's closed", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		onTestFinished(() => warn.mockRestore());
		const name = createName();
		const raw = await openRaw(name);
		const removing = IndexedDBStorage.remove(name);
		await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());

		expect(warn.mock.calls[0][0]).toContain(`Deletion of "${name}" is blocked`);
		raw.close();
		await removing;
		expect(await getDatabaseNames()).not.toContain(name);
	});
});
