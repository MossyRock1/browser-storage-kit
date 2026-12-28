import { expect, onTestFinished, test, vi } from "vitest";
import type { StoreSchema } from "../src";
import { createName, openRaw, openTab, type User } from "./helpers";

type Stores = { users: User; admins: User };

/** Creates the database in a new tab, like the next visit with a changed schema. */
async function visit(name: string, users: StoreSchema<User> = {}) {
	return (await openTab()).create<{ users: User }>({ name, stores: { users } });
}

test("creates all stores and indexes in a single version", async () => {
	const tab = await openTab();
	const db = tab.create<Stores>({
		name: createName(),
		stores: { users: { indexes: ["city", "age"], unique: ["email"] }, admins: {} },
	});
	const connection = await db.open();
	const users = connection.transaction("users").objectStore("users");

	expect(connection.version).toBe(1);
	expect([...connection.objectStoreNames]).toEqual(["admins", "users"]);
	expect([...users.indexNames]).toEqual(["age", "city", "email"]);
	expect(users.index("email").unique).toBe(true);
	expect(users.index("city").unique).toBe(false);
});

test("keeps the version if nothing changed", async () => {
	const name = createName();
	await (await visit(name, { indexes: ["city"] })).open();
	const connection = await (await visit(name, { indexes: ["city"] })).open();

	expect(connection.version).toBe(1);
});

test("adds a store and keeps the records", async () => {
	const name = createName();
	await (await visit(name)).store("users").set({ name: "Ana" });
	const tab = await openTab();
	const db = tab.create<Stores>({ name, stores: { users: {}, admins: {} } });
	await db.store("admins").set({ name: "Ben" });

	expect((await db.open()).version).toBe(2);
	expect(await db.store("users").getAll()).toEqual([{ id: 1, name: "Ana" }]);
});

test("adds multiple indexes at once and includes existing records", async () => {
	const name = createName();
	await (await visit(name)).store("users").set({ name: "Ana", city: "Berlin", age: 25 });
	const db = await visit(name, { indexes: ["city", "age"] });

	expect((await db.open()).version).toBe(2);
	expect(await db.store("users").query((q) => q.where("city", "Berlin").count())).toBe(1);
	expect(await db.store("users").query((q) => q.between("age", 20, 30).count())).toBe(1);
});

test("continues from the version of an existing database", async () => {
	const name = createName();
	const raw = await openRaw(name, 7, (db) => db.createObjectStore("other"));
	raw.close();
	const connection = await (await visit(name)).open();

	expect(connection.version).toBe(8);
	expect([...connection.objectStoreNames]).toEqual(["other", "users"]);
});

test("never removes stores or indexes", async () => {
	const name = createName();
	const tab = await openTab();
	const stores = { users: { indexes: ["city" as const] }, admins: {} };
	await tab.create<Stores>({ name, stores }).store("admins").set({ name: "Ben" });
	const connection = await (await visit(name)).open();

	expect(connection.version).toBe(1);
	expect([...connection.objectStoreNames]).toEqual(["admins", "users"]);
});

test("keeps the key of an existing store, even if the schema has another one", async () => {
	const name = createName();
	await (await visit(name)).open();
	const db = await visit(name, { keyPath: "email", autoIncrement: false });

	expect(await db.store("users").set({ name: "Ana", email: "a@example.com" })).toBe(1);
});

test("turns a normal index into a unique one", async () => {
	const name = createName();
	const before = await visit(name, { indexes: ["email"] });
	await before.store("users").set({ name: "Ana", email: "a@example.com" });
	const users = (await visit(name, { unique: ["email"] })).store("users");
	const duplicate = users.set({ name: "Ben", email: "a@example.com" });

	await expect(duplicate).rejects.toMatchObject({ name: "UniqueError", field: "email" });
	expect(await users.query((q) => q.where("email", "a@example.com").count())).toBe(1);
});

test("a unique field stays unique, even if the schema no longer has it", async () => {
	const name = createName();
	const before = await visit(name, { unique: ["email"] });
	await before.store("users").set({ name: "Ana", email: "a@example.com" });
	const users = (await visit(name)).store("users");
	const duplicate = users.set({ name: "Ben", email: "a@example.com" });

	await expect(duplicate).rejects.toMatchObject({ name: "UniqueError", field: "email" });
});

test("fails to add unique over duplicates, but loses nothing", async () => {
	const name = createName();
	const before = (await visit(name)).store("users");
	await before.set({ name: "Ana", email: "a@example.com" });
	await before.set({ name: "Ben", email: "a@example.com" });
	const after = (await visit(name, { unique: ["email"] })).store("users");

	const error = await after.getAll().catch((e) => e);
	expect(error.message).toContain(`[IndexedDB] Upgrade of Database "${name}" failed: `);
	expect(error.message).toContain("email");
	expect(error.cause).toMatchObject({ name: "ConstraintError" });
	expect(await before.getAll()).toHaveLength(2);

	// works without a reload once the duplicate is gone
	await before.update(2, { email: "b@example.com" });
	expect(await after.getAll()).toHaveLength(2);
});

test("an open tab doesn't block the upgrade and keeps working", async () => {
	const name = createName();
	const oldTab = (await visit(name)).store("users");
	await oldTab.set({ name: "Ana", city: "Berlin" });
	const newTab = (await visit(name, { indexes: ["city"] })).store("users");
	await newTab.set({ name: "Ben", city: "Bonn" });

	expect(await oldTab.getAll()).toHaveLength(2);
	expect(await oldTab.set({ name: "Cem" })).toBe(3);
	expect(await newTab.getAll()).toHaveLength(3);
});

test("multiple tabs can upgrade at the same time", async () => {
	const name = createName();
	const fields = ["city", "age", "email", "name"] as const;
	const tabs = await Promise.all(fields.map((field) => visit(name, { indexes: [field] })));
	await Promise.all(tabs.map((db, i) => db.store("users").set({ name: `User ${i}` })));
	const connection = await tabs[0].open();
	const users = connection.transaction("users").objectStore("users");

	expect([...users.indexNames]).toEqual(["age", "city", "email", "name"]);
	expect(await tabs[0].store("users").getAll()).toHaveLength(4);
});

test("warns if a foreign connection blocks, continues once it's closed", async () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	onTestFinished(() => warn.mockRestore());
	const name = createName();
	const raw = await openRaw(name);
	const saving = (await visit(name)).store("users").set({ name: "Ana" });
	await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());

	expect(warn.mock.calls[0][0]).toContain(`Upgrade of Database "${name}" is blocked`);
	raw.close();
	expect(await saving).toBe(1);
});
