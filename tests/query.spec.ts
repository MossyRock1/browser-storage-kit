import { describe, expect, onTestFinished, test, vi } from "vitest";
import { IndexedDBStorage, type Store, type StoreSchema } from "../src";
import { createName, type User } from "./helpers";

const records: User[] = [
	{ name: "Ana", city: "Berlin", age: 25, tags: ["vue", "ts"], born: new Date("2001-05-01") },
	{ name: "Ben", city: "Bonn", age: 40, tags: ["css"], born: new Date("1986-05-01") },
	{ name: "Cem", city: "Berlin", age: 18, tags: [], active: true },
	{ name: "Dana", city: "Bern", age: 30, tags: ["vite", "vue"], born: new Date("2001-05-01") },
	{ name: "Eli" },
	{ name: "Finn", city: "berlin", age: 30, tags: ["ts"], active: false },
];

async function createUsers(options: StoreSchema<User>): Promise<Store<User>> {
	const db = IndexedDBStorage.create<{ users: User }>({
		name: createName(),
		stores: { users: options },
	});
	const users = db.store("users");
	for (const record of records) await users.set(record);

	return users;
}

/** Sorted, because the order isn't guaranteed without `orderBy()`. */
function getNames(users: User[]): string[] {
	return users.map((user) => user.name).sort();
}

// an index only makes a query faster, the result has to be the same
describe.each<[string, StoreSchema<User>]>([
	["without an index", {}],
	["with an index", { indexes: ["city", "age", "tags", "born"] }],
])("%s", (_, options) => {
	test("where: finds the exact value", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("city", "Berlin")))).toEqual(["Ana", "Cem"]);
		expect(await users.query((q) => q.where("city", "Paris"))).toEqual([]);
	});

	test("where: finds a list by any of its entries", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("tags", "vue")))).toEqual(["Ana", "Dana"]);
	});

	test("where: compares dates by their time", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.where("born", new Date("2001-05-01")));

		expect(getNames(result)).toEqual(["Ana", "Dana"]);
	});

	test("where: matches strings and list entries by regex", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("city", /^ber/i)))).toEqual(["Ana", "Cem", "Dana", "Finn"]);
		expect(getNames(await users.query((q) => q.where("tags", /^v/)))).toEqual(["Ana", "Dana"]);
	});

	test("where: skips no record with a global regex", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.where("city", /^Ber/g));

		expect(getNames(result)).toEqual(["Ana", "Cem", "Dana"]);
	});

	test("where: finds booleans, although they can't be a key", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("active", true)))).toEqual(["Cem"]);
		expect(getNames(await users.query((q) => q.where("active", false)))).toEqual(["Finn"]);
	});

	test("where: finds missing values, although no index contains them", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("city", undefined)))).toEqual(["Eli"]);
	});

	test("where: filters by a function", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.where((user) => user.name.length === 4));

		expect(getNames(result)).toEqual(["Dana", "Finn"]);
	});

	test("where: a record has to match all conditions", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.where("city", "Berlin").where("tags", "vue")))).toEqual(["Ana"]);
		// the same field twice
		expect(getNames(await users.query((q) => q.where("tags", "vue").where("tags", "ts")))).toEqual(["Ana"]);
		expect(await users.query((q) => q.where("city", "Berlin").where("city", "Bonn"))).toEqual([]);
	});

	test("between: includes both limits", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.between("age", 18, 30));

		expect(getNames(result)).toEqual(["Ana", "Cem", "Dana", "Finn"]);
	});

	test("between: leaves one side open", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.between("age", 30)))).toEqual(["Ben", "Dana", "Finn"]);
		expect(getNames(await users.query((q) => q.between("age", undefined, 25)))).toEqual(["Ana", "Cem"]);
	});

	test("between: accepts the same limit twice", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.between("age", 30, 30)))).toEqual(["Dana", "Finn"]);
	});

	test("between: works with strings and dates", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.between("city", "Berlin", "Bern")))).toEqual(["Ana", "Cem", "Dana"]);
		expect(getNames(await users.query((q) => q.between("born", new Date("2000-01-01"))))).toEqual(["Ana", "Dana"]);
	});

	test("between: returns a list only once, even if multiple entries match", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.between("tags", "ts", "vue"));

		expect(getNames(result)).toEqual(["Ana", "Dana", "Finn"]);
		expect(await users.query((q) => q.between("tags", "ts", "vue").count())).toBe(3);
	});

	test("between: narrows down when used twice", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.between("age", 20).between("age", undefined, 30));

		expect(getNames(result)).toEqual(["Ana", "Dana", "Finn"]);
	});

	test("between: rejects reversed limits", async () => {
		const users = await createUsers(options);
		const reversed = users.query((q) => q.between("age", 30, 18));

		await expect(reversed).rejects.toMatchObject({ name: "DataError" });
	});

	test("between: doesn't filter without limits", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.between("age", undefined))).toHaveLength(6);
		expect(getNames(await users.query((q) => q.between("age", 30).between("age", undefined)))).toEqual(["Ben", "Dana", "Finn"]);
	});

	test("between: accepts infinity as an open limit", async () => {
		const users = await createUsers(options);
		const from = await users.query((q) => q.between("age", 30, Infinity));
		const to = await users.query((q) => q.between("age", -Infinity, 25));
		const both = await users.query((q) => q.between("age", -Infinity, Infinity));

		expect(getNames(from)).toEqual(["Ben", "Dana", "Finn"]);
		expect(getNames(to)).toEqual(["Ana", "Cem"]);
		// everyone with an age
		expect(getNames(both)).toEqual(["Ana", "Ben", "Cem", "Dana", "Finn"]);
	});

	test("contains: finds parts of a text, ignores upper and lower case", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.contains("city", "ERL")))).toEqual(["Ana", "Cem", "Finn"]);
		expect(await users.query((q) => q.contains("city", "Paris"))).toEqual([]);
	});

	test("contains: finds a list by any of its entries", async () => {
		const users = await createUsers(options);

		expect(getNames(await users.query((q) => q.contains("tags", "V")))).toEqual(["Ana", "Dana"]);
		expect(getNames(await users.query((q) => q.contains("tags", "v").contains("tags", "ts")))).toEqual(["Ana"]);
	});

	test("contains: doesn't filter by empty text", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.contains("city", ""))).toHaveLength(6);
	});

	test("contains: treats special characters as text", async () => {
		const users = await createUsers(options);
		await users.set({ name: "Gus", city: "Halle (Saale)" });

		expect(getNames(await users.query((q) => q.contains("city", "e (s")))).toEqual(["Gus"]);
		expect(await users.query((q) => q.contains("city", "B.r"))).toEqual([]);
	});

	test("orderBy: sorts in both directions, missing values come last", async () => {
		const users = await createUsers(options);
		const ascending = await users.query((q) => q.orderBy("age"));
		const descending = await users.query((q) => q.orderBy("age", "desc"));

		expect(ascending.map((user) => user.age)).toEqual([18, 25, 30, 30, 40, undefined]);
		expect(descending.map((user) => user.age)).toEqual([40, 30, 30, 25, 18, undefined]);
	});

	test("orderBy: sorts dates, and text regardless of upper and lower case", async () => {
		const users = await createUsers(options);
		const byCity = await users.query((q) => q.where("city", /./).orderBy("city"));
		const byBirth = await users.query((q) => q.orderBy("born").first());

		expect(byCity.map((user) => user.city)).toEqual(["berlin", "Berlin", "Berlin", "Bern", "Bonn"]);
		expect(byBirth?.name).toBe("Ben");
	});

	test("orderBy: sorts umlauts next to their letter", async () => {
		const users = await createUsers(options);
		await users.clear();
		for (const name of ["Zoe", "ana", "\u00c4milia", "Ben"]) await users.set({ name });
		const ascending = await users.query((q) => q.orderBy("name"));
		const descending = await users.query((q) => q.orderBy("name", "desc"));

		expect(ascending.map((user) => user.name)).toEqual(["\u00c4milia", "ana", "Ben", "Zoe"]);
		expect(descending.map((user) => user.name)).toEqual(["Zoe", "Ben", "ana", "\u00c4milia"]);
	});

	test("limit: sorts before it cuts off", async () => {
		const users = await createUsers(options);
		const result = await users.query((q) => q.limit(2).orderBy("age"));

		expect(result.map((user) => user.name)).toEqual(["Cem", "Ana"]);
	});

	test("limit: accepts 0 and more than there is", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.limit(0))).toEqual([]);
		expect(await users.query((q) => q.limit(100))).toHaveLength(6);
	});

	test("limit: returns everything for undefined", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.limit(2).limit(undefined))).toHaveLength(6);
	});

	test("first: returns a single record or undefined", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.orderBy("age", "desc").first())).toMatchObject({
			name: "Ben",
		});
		expect(await users.query((q) => q.where("city", "Paris").first())).toBeUndefined();
	});

	test("count: returns the number of records and respects the limit", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q.count())).toBe(6);
		expect(await users.query((q) => q.where("city", "Berlin").count())).toBe(2);
		expect(await users.query((q) => q.where("city", "Paris").count())).toBe(0);
		expect(await users.query((q) => q.limit(4).count())).toBe(4);
	});

	test("returns everything without conditions", async () => {
		const users = await createUsers(options);

		expect(await users.query((q) => q)).toHaveLength(6);
	});

	test("rejects with the error of a condition", async () => {
		const users = await createUsers(options);
		const result = users.query((q) =>
			q.where(() => {
				throw new Error("broken condition");
			})
		);

		await expect(result).rejects.toThrow("broken condition");
	});
});

describe("reading", () => {
	/** Tracks whether records are read through an index or from the whole store. */
	function countReads() {
		const index = vi.spyOn(IDBIndex.prototype, "getAll");
		const store = vi.spyOn(IDBObjectStore.prototype, "getAll");
		onTestFinished(() => {
			index.mockRestore();
			store.mockRestore();
		});

		return { index, store };
	}

	test("uses the index if there is one", async () => {
		const users = await createUsers({ indexes: ["city"], unique: ["name"] });
		const { index, store } = countReads();
		await users.query((q) => q.where("city", "Berlin"));
		await users.query((q) => q.where("name", "Ana"));
		await users.query((q) => q.where("age", 25).between("city", "A", "Z"));

		expect(index).toHaveBeenCalledTimes(3);
		expect(store).not.toHaveBeenCalled();
	});

	test("reads everything if no index fits", async () => {
		const users = await createUsers({ indexes: ["city"] });
		const { index, store } = countReads();
		await users.query((q) => q.where("age", 25));
		await users.query((q) => q.where("city", /Berlin/));
		await users.query((q) => q.where("city", undefined));

		expect(index).not.toHaveBeenCalled();
		expect(store).toHaveBeenCalledTimes(3);
	});

	test("sees changes to an indexed field", async () => {
		const users = await createUsers({ indexes: ["city"] });
		await users.update(1, { city: "Bonn" });
		await users.remove(2);

		expect(getNames(await users.query((q) => q.where("city", "Bonn")))).toEqual(["Ana"]);
	});
});
