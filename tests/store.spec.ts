import { describe, expect, onTestFinished, test, vi } from "vitest";
import { IndexedDBStorage, UniqueError, type StoreSchema } from "../src";
import { createName, type User } from "./helpers";

/** Creates a database with a single store. */
function createUsers(options: StoreSchema<User> = {}) {
	const stores = { users: options };

	return IndexedDBStorage.create<{ users: User }>({ name: createName(), stores }).store("users");
}

describe("set", () => {
	test("generates a key and saves it in the record", async () => {
		const users = createUsers();

		expect(await users.set({ name: "Ana" })).toBe(1);
		expect(await users.set({ name: "Ben" })).toBe(2);
		expect(await users.get(2)).toEqual({ id: 2, name: "Ben" });
	});

	test("uses the given key and continues counting after it", async () => {
		const users = createUsers();

		expect(await users.set({ id: 10, name: "Ana" })).toBe(10);
		expect(await users.set({ name: "Ben" })).toBe(11);
	});

	test("replaces the whole record if the key exists", async () => {
		const users = createUsers();
		await users.set({ id: 1, name: "Ana", city: "Berlin" });
		await users.set({ id: 1, name: "Ben" });

		expect(await users.getAll()).toEqual([{ id: 1, name: "Ben" }]);
	});

	test("saves a copy, later changes don't affect it", async () => {
		const users = createUsers();
		const user: User = { name: "Ana", tags: ["vue"] };
		await users.set(user);
		user.tags?.push("ts");

		expect(user.id).toBeUndefined();
		expect(await users.get(1)).toEqual({ id: 1, name: "Ana", tags: ["vue"] });
	});

	test("gives every record its own key when saving in parallel", async () => {
		const users = createUsers();
		const keys = await Promise.all(Array.from({ length: 100 }, (_, i) => users.set({ name: `User ${i}` })));

		expect(new Set(keys).size).toBe(100);
		expect(await users.getAll()).toHaveLength(100);
	});

	test("keeps values that JSON would lose", async () => {
		type File = {
			id?: number;
			date: Date;
			map: Map<string, number>;
			blob: Blob;
			none: undefined;
		};
		const db = IndexedDBStorage.create<{ files: File }>({
			name: createName(),
			stores: { files: {} },
		});
		const files = db.store("files");
		await files.set({
			date: new Date(0),
			map: new Map([["a", 1]]),
			blob: new Blob(["text"]),
			none: undefined,
		});
		const file = await files.get(1);

		expect(file?.date).toEqual(new Date(0));
		expect(file?.map.get("a")).toBe(1);
		expect(await file?.blob.text()).toBe("text");
		expect(file).toHaveProperty("none", undefined);
	});

	test("rejects values the browser can't save", async () => {
		const users = createUsers();
		const user = { name: "Ana", greet: () => "Hi" };

		await expect(users.set(user)).rejects.toMatchObject({ name: "DataCloneError" });
		expect(await users.getAll()).toEqual([]);
	});

	test("rejects invalid keys", async () => {
		const users = createUsers();
		const user = { id: true, name: "Ana" } as unknown as User;

		await expect(users.set(user)).rejects.toMatchObject({ name: "DataError" });
	});

	test("keeps the error if the browser aborts the write", async () => {
		const users = createUsers({ unique: ["email"] });
		const original = IDBObjectStore.prototype.put;
		const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value: unknown) {
			const saving = original.call(this, value);
			this.transaction.abort();

			return saving;
		});
		onTestFinished(() => put.mockRestore());

		await expect(users.set({ name: "Ana" })).rejects.toMatchObject({ name: "AbortError" });
	});

	test("still works after a failed write", async () => {
		const users = createUsers();
		const results = await Promise.allSettled([users.set({ id: NaN, name: "Broken" }), users.set({ name: "Ana" })]);

		expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled"]);
		expect(await users.getAll()).toHaveLength(1);
	});
});

describe("get, getAll and exists", () => {
	test("returns undefined for a missing record", async () => {
		expect(await createUsers().get(1)).toBeUndefined();
	});

	test("tells the number 1 and the text '1' apart", async () => {
		const users = createUsers();
		await users.set({ id: 1, name: "Ana" });

		expect(await users.get("1")).toBeUndefined();
		expect(await users.exists("1")).toBe(false);
	});

	test("rejects invalid keys", async () => {
		const key = null as unknown as IDBValidKey;

		await expect(createUsers().get(key)).rejects.toMatchObject({ name: "DataError" });
	});

	test("returns all records, sorted by key", async () => {
		const users = createUsers();
		await users.set({ id: 3, name: "Cem" });
		await users.set({ id: 1, name: "Ana" });

		expect((await users.getAll()).map((user) => user.id)).toEqual([1, 3]);
	});

	test("returns an empty list for an empty store", async () => {
		expect(await createUsers().getAll()).toEqual([]);
	});

	test("finds a record with the key 0", async () => {
		const users = createUsers();
		await users.set({ id: 0, name: "Ana" });

		expect(await users.exists(0)).toBe(true);
		expect(await users.exists(1)).toBe(false);
	});
});

describe("update", () => {
	test("only changes the given fields", async () => {
		const users = createUsers();
		await users.set({ name: "Ana", city: "Berlin", age: 25 });

		expect(await users.update(1, { city: "Bonn" })).toBe(1);
		expect(await users.get(1)).toEqual({ id: 1, name: "Ana", city: "Bonn", age: 25 });
	});

	test("replaces lists instead of merging them", async () => {
		const users = createUsers();
		await users.set({ name: "Ana", tags: ["vue", "ts"] });
		await users.update(1, { tags: ["css"] });

		expect((await users.get(1))?.tags).toEqual(["css"]);
	});

	test("can empty a field with undefined", async () => {
		const users = createUsers();
		await users.set({ name: "Ana", city: "Berlin" });
		await users.update(1, { city: undefined });

		expect((await users.get(1))?.city).toBeUndefined();
	});

	test("loses no change when updating in parallel", async () => {
		const users = createUsers();
		await users.set({ name: "Ana" });
		await Promise.all([users.update(1, { city: "Bonn" }), users.update(1, { age: 30 }), users.update(1, { email: "ana@example.com" })]);

		expect(await users.get(1)).toEqual({
			id: 1,
			name: "Ana",
			city: "Bonn",
			age: 30,
			email: "ana@example.com",
		});
	});

	test("rejects if the record is missing and doesn't create it", async () => {
		const users = createUsers();

		await expect(users.update(9, { city: "Bonn" })).rejects.toThrow('No record with "9" in Store "users"');
		expect(await users.getAll()).toEqual([]);
	});

	test("rejects changing the key and keeps the record", async () => {
		const users = createUsers();
		await users.set({ name: "Ana" });

		await expect(users.update(1, { id: 5 })).rejects.toMatchObject({ name: "DataError" });
		expect(await users.getAll()).toEqual([{ id: 1, name: "Ana" }]);
	});
});

describe("setMany", () => {
	test("saves all records and returns their keys in order", async () => {
		const users = createUsers();
		const keys = await users.setMany([{ name: "Ana" }, { id: 10, name: "Ben" }, { name: "Cem" }]);

		expect(keys).toEqual([1, 10, 11]);
		expect((await users.getAll()).map((user) => user.name)).toEqual(["Ana", "Ben", "Cem"]);
	});

	test("ignores an empty list", async () => {
		expect(await createUsers().setMany([])).toEqual([]);
	});

	test("saves nothing if a single record is invalid", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		const taken = users.setMany([{ name: "Ben" }, { name: "Cem", email: "a@example.com" }]);
		const invalid = users.setMany([{ name: "Ben" }, { id: NaN, name: "Cem" }]);

		await expect(taken).rejects.toMatchObject({ name: "UniqueError", field: "email" });
		await expect(invalid).rejects.toMatchObject({ name: "DataError" });
		expect(await users.getAll()).toHaveLength(1);
	});

	test("finds duplicates inside the list", async () => {
		const users = createUsers({ unique: ["email"] });
		const saving = users.setMany([
			{ name: "Ana", email: "a@example.com" },
			{ name: "Ben", email: "a@example.com" },
		]);

		await expect(saving).rejects.toMatchObject({ name: "UniqueError", field: "email" });
		expect(await users.getAll()).toEqual([]);
	});
});

describe("updateMany and removeMany", () => {
	const records: User[] = [
		{ name: "Ana", city: "Berlin", age: 25 },
		{ name: "Ben", city: "Bonn", age: 40 },
		{ name: "Cem", city: "Berlin", age: 18 },
	];

	async function createFilled(options?: StoreSchema<User>) {
		const users = createUsers(options);
		await users.setMany(records);

		return users;
	}

	test("updateMany: changes the records of a query", async () => {
		const users = await createFilled();
		const keys = await users.updateMany((q) => q.where("city", "Berlin"), { city: "Bern" });

		expect(keys).toEqual([1, 3]);
		expect(await users.getAll()).toEqual([
			{ id: 1, name: "Ana", city: "Bern", age: 25 },
			{ id: 2, name: "Ben", city: "Bonn", age: 40 },
			{ id: 3, name: "Cem", city: "Bern", age: 18 },
		]);
	});

	test("updateMany: changes records by key", async () => {
		const users = await createFilled();

		expect(await users.updateMany([3, 2], { age: 50 })).toEqual([3, 2]);
		expect((await users.getAll()).map((user) => user.age)).toEqual([25, 50, 50]);
	});

	test("updateMany: respects the order and limit of the query", async () => {
		const users = await createFilled();

		expect(await users.updateMany((q) => q.orderBy("age").limit(2), { age: 1 })).toEqual([3, 1]);
	});

	test("updateMany: changes nothing if a key is missing", async () => {
		const users = await createFilled();

		await expect(users.updateMany([1, 9], { age: 50 })).rejects.toThrow('No record with "9"');
		expect((await users.get(1))?.age).toBe(25);
	});

	test("updateMany: changes nothing if a value is taken", async () => {
		const users = await createFilled({ unique: ["email"] });
		const update = users.updateMany((q) => q, { email: "a@example.com" });

		await expect(update).rejects.toMatchObject({ name: "UniqueError", field: "email" });
		expect(await users.query((q) => q.where("email", undefined).count())).toBe(3);
	});

	test("updateMany: checks every record with parse", async () => {
		const parse = vi.fn((record: unknown) => record as User);
		const users = await createFilled({ parse });
		parse.mockClear();
		await users.updateMany([1, 2], { age: 50 });

		expect(parse).toHaveBeenCalledTimes(2);
		expect(parse).toHaveBeenLastCalledWith({ id: 2, name: "Ben", city: "Bonn", age: 50 });
	});

	test("removeMany: removes the records of a query", async () => {
		const users = await createFilled();
		await users.removeMany((q) => q.where("city", "Berlin"));

		expect((await users.getAll()).map((user) => user.name)).toEqual(["Ben"]);
	});

	test("removeMany: removes records by key, ignores missing ones", async () => {
		const users = await createFilled();
		await users.removeMany([1, 9, 3]);

		expect((await users.getAll()).map((user) => user.name)).toEqual(["Ben"]);
	});

	test("removeMany: removes nothing if a condition fails", async () => {
		const users = await createFilled();
		const removal = users.removeMany((q) =>
			q.where(() => {
				throw new Error("broken condition");
			})
		);

		await expect(removal).rejects.toThrow("broken condition");
		expect(await users.getAll()).toHaveLength(3);
	});

	test("both do nothing without a match", async () => {
		const users = await createFilled();

		expect(await users.updateMany([], { age: 50 })).toEqual([]);
		expect(await users.updateMany((q) => q.where("city", "Paris"), { age: 50 })).toEqual([]);
		await users.removeMany([]);
		await users.removeMany((q) => q.where("city", "Paris"));
		expect((await users.getAll()).map((user) => user.age)).toEqual([25, 40, 18]);
	});

	test("both work with a combined key", async () => {
		const users = await createFilled({ keyPath: ["city", "name"] });
		const keys = await users.updateMany((q) => q.where("age", 18), { age: 19 });
		expect(keys).toEqual([["Berlin", "Cem"]]);

		await users.removeMany([["Berlin", "Ana"]]);
		await users.removeMany((q) => q.where("city", "Bonn"));
		expect(await users.getAll()).toEqual([{ name: "Cem", city: "Berlin", age: 19 }]);
	});
});

describe("remove and clear", () => {
	test("only removes the given record", async () => {
		const users = createUsers();
		await users.set({ name: "Ana" });
		await users.set({ name: "Ben" });
		await users.remove(1);

		expect(await users.getAll()).toEqual([{ id: 2, name: "Ben" }]);
	});

	test("ignores a missing record", async () => {
		await expect(createUsers().remove(9)).resolves.toBeUndefined();
	});

	test("removes all records, but never reuses their keys", async () => {
		const users = createUsers();
		await users.set({ name: "Ana" });
		await users.set({ name: "Ben" });
		await users.clear();

		expect(await users.getAll()).toEqual([]);
		expect(await users.set({ name: "Cem" })).toBe(3);
	});

	test("leaves other stores alone", async () => {
		const db = IndexedDBStorage.create<{ users: User; admins: User }>({
			name: createName(),
			stores: { users: {}, admins: {} },
		});
		await db.store("users").set({ name: "Ana" });
		await db.store("admins").set({ name: "Ben" });
		await db.store("users").clear();

		expect(await db.store("admins").getAll()).toEqual([{ id: 1, name: "Ben" }]);
	});
});

describe("keyPath", () => {
	test("uses another field as the key", async () => {
		const users = createUsers({ keyPath: "email", autoIncrement: false });

		expect(await users.set({ name: "Ana", email: "ana@example.com" })).toBe("ana@example.com");
		expect((await users.get("ana@example.com"))?.name).toBe("Ana");
	});

	test("rejects a record without a key if none is generated", async () => {
		const users = createUsers({ autoIncrement: false });

		await expect(users.set({ name: "Ana" })).rejects.toMatchObject({ name: "DataError" });
	});

	test("only generates missing keys for `id` by default", async () => {
		const byEmail = createUsers({ keyPath: "email" });
		const byAge = createUsers({ keyPath: "age", autoIncrement: true });

		await expect(byEmail.set({ name: "Ana" })).rejects.toMatchObject({ name: "DataError" });
		expect(await byEmail.getAll()).toEqual([]);
		expect(await byAge.set({ name: "Ana" })).toBe(1);
	});

	test("combines multiple fields into one key", async () => {
		const users = createUsers({ keyPath: ["city", "name"] });
		await users.set({ name: "Ana", city: "Berlin", age: 25 });
		await users.set({ name: "Ana", city: "Bonn", age: 40 });

		expect((await users.get(["Bonn", "Ana"]))?.age).toBe(40);
		await expect(users.set({ name: "Ana" })).rejects.toMatchObject({ name: "DataError" });
	});
});

describe("parse", () => {
	function parseUser(record: unknown): User {
		const user = record as User;
		if (typeof user.name !== "string") throw new TypeError("name must be a string");

		return { ...user, name: user.name.trim() };
	}

	const wrongName = { name: 42 } as unknown as User;

	test("saves the returned record", async () => {
		const users = createUsers({ parse: parseUser });
		await users.set({ name: "  Ana  " });

		expect(await users.get(1)).toEqual({ id: 1, name: "Ana" });
	});

	test("rejects with its error and saves nothing", async () => {
		const users = createUsers({ parse: parseUser });

		await expect(users.set(wrongName)).rejects.toThrow("name must be a string");
		expect(await users.getAll()).toEqual([]);
	});

	test("checks the whole record on update and keeps the old one", async () => {
		const parse = vi.fn(parseUser);
		const users = createUsers({ parse });
		await users.set({ name: "Ana", age: 25 });

		await users.update(1, { age: 26 });
		expect(parse).toHaveBeenLastCalledWith({ id: 1, name: "Ana", age: 26 });

		await expect(users.update(1, wrongName)).rejects.toThrow("name must be a string");
		expect(await users.get(1)).toEqual({ id: 1, name: "Ana", age: 26 });
	});

	test("doesn't run when reading", async () => {
		const parse = vi.fn(parseUser);
		const users = createUsers({ parse });
		await users.set({ name: "Ana" });
		parse.mockClear();
		await users.get(1);
		await users.getAll();
		await users.query((q) => q.where("name", "Ana"));

		expect(parse).not.toHaveBeenCalled();
	});

	test("rejects an async parse instead of saving a promise", async () => {
		const parse = (async (record: unknown) => record) as unknown as (record: unknown) => User;
		const users = createUsers({ parse });

		await expect(users.set({ name: "Ana" })).rejects.toMatchObject({ name: "DataCloneError" });
	});
});

describe("unique", () => {
	test("rejects a duplicate and keeps the first record", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		const duplicate = users.set({ name: "Ben", email: "a@example.com" });

		await expect(duplicate).rejects.toMatchObject({ name: "UniqueError", field: "email" });
		expect((await users.getAll()).map((user) => user.name)).toEqual(["Ana"]);
	});

	test("explains the error and keeps the original one", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		const error = await users.set({ name: "Ben", email: "a@example.com" }).catch((e) => e);

		expect(error).toBeInstanceOf(UniqueError);
		expect(error.message).toBe('[IndexedDB] "email" must be unique in Store "users".');
		expect(error.cause).toMatchObject({ name: "ConstraintError" });
	});

	test("names the right field, not the record's own value", async () => {
		const users = createUsers({ unique: ["email", "name"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		await users.set({ name: "Ben", email: "b@example.com" });
		const saving = users.set({ id: 2, name: "Ana", email: "b@example.com" });
		const update = users.update(2, { name: "Ana" });

		await expect(saving).rejects.toMatchObject({ name: "UniqueError", field: "name" });
		await expect(update).rejects.toMatchObject({ name: "UniqueError", field: "name" });
	});

	test("names the right field with a combined key", async () => {
		const users = createUsers({ keyPath: ["city", "name"], unique: ["email", "age"] });
		await users.set({ name: "Ana", city: "Berlin", email: "a@example.com", age: 25 });
		await users.set({ name: "Ben", city: "Berlin", email: "b@example.com", age: 40 });
		const update = users.update(["Berlin", "Ben"], { age: 25 });

		await expect(update).rejects.toMatchObject({ name: "UniqueError", field: "age" });
	});

	test("only saves one of two duplicates written in parallel", async () => {
		const users = createUsers({ unique: ["email"] });
		const results = await Promise.allSettled([
			users.set({ name: "Ana", email: "a@example.com" }),
			users.set({ name: "Ben", email: "a@example.com" }),
		]);

		expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
	});

	test("allows any number of records without a value", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana" });
		await users.set({ name: "Ben", email: undefined });

		expect(await users.getAll()).toHaveLength(2);
	});

	test("allows saving the same record again", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ id: 1, name: "Ana", email: "a@example.com" });
		await users.set({ id: 1, name: "Anna", email: "a@example.com" });
		await users.update(1, { age: 25 });

		expect(await users.get(1)).toMatchObject({ name: "Anna", age: 25 });
	});

	test("rejects an update to a taken value and keeps both records", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		await users.set({ name: "Ben", email: "b@example.com" });
		const update = users.update(2, { email: "a@example.com" });

		await expect(update).rejects.toMatchObject({ name: "UniqueError", field: "email" });
		expect((await users.get(2))?.email).toBe("b@example.com");
	});

	test("frees the value once the record is removed", async () => {
		const users = createUsers({ unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		await users.remove(1);

		await expect(users.set({ name: "Ben", email: "a@example.com" })).resolves.toBe(2);
	});

	test("compares every entry of a list", async () => {
		const users = createUsers({ unique: ["tags"] });
		await users.set({ name: "Ana", tags: ["vue", "vue"] });
		const duplicate = users.set({ name: "Ben", tags: ["css", "vue"] });

		await expect(duplicate).rejects.toMatchObject({ name: "UniqueError", field: "tags" });
	});

	test("wins if a field is listed in both options", async () => {
		const users = createUsers({ indexes: ["email"], unique: ["email"] });
		await users.set({ name: "Ana", email: "a@example.com" });
		const duplicate = users.set({ name: "Ben", email: "a@example.com" });

		await expect(duplicate).rejects.toMatchObject({ name: "UniqueError", field: "email" });
	});
});
