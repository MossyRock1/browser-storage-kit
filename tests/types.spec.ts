import { expectTypeOf, test } from "vitest";
import { IndexedDBStorage, WebStorage, type NewRecord, type StoreSchema } from "../src";
import type { User } from "./helpers";

// checked by `npm run typecheck`, the functions are never called

test("results have the right type", () => {
	const check = () => {
		const db = IndexedDBStorage.create<{ users: User }>({ name: "app", stores: { users: {} } });
		const users = db.store("users");

		expectTypeOf(users.get(1)).resolves.toEqualTypeOf<User | undefined>();
		expectTypeOf(users.getAll()).resolves.toEqualTypeOf<User[]>();
		expectTypeOf(users.query((q) => q.where("age", 1))).resolves.toEqualTypeOf<User[]>();
		expectTypeOf(users.query((q) => q.first())).resolves.toEqualTypeOf<User | undefined>();
		expectTypeOf(users.query((q) => q.count())).resolves.toEqualTypeOf<number>();
		expectTypeOf(WebStorage.local.get<number>("key")).toEqualTypeOf<number | undefined>();
	};

	expectTypeOf(check).toBeFunction();
});

test("only new records can miss their id", () => {
	type Saved = { id: number; name: string };
	type Pet = { id: number; kind: "cat"; lives: number } | { id: number; kind: "dog"; tricks: string[] };

	const check = () => {
		const db = IndexedDBStorage.create<{ users: Saved; pets: Pet; notes: { text: string } }>({
			name: "app",
			stores: {
				users: { parse: () => ({ name: "Ana" }) },
				pets: {},
				notes: { keyPath: "text" },
			},
		});
		const users = db.store("users");

		users.set({ name: "Ana" });
		users.set({ id: 1, name: "Ana" });
		users.setMany([{ name: "Ana" }, { id: 2, name: "Ben" }]);
		expectTypeOf(users.get(1)).resolves.toEqualTypeOf<Saved | undefined>();
		expectTypeOf(users.query((q) => q)).resolves.toEqualTypeOf<Saved[]>();

		// @ts-expect-error only the id can be missing
		users.set({ id: 1 });
		// @ts-expect-error wrong type
		users.set({ id: "1", name: "Ana" });

		db.store("pets").set({ kind: "cat", lives: 9 });
		// @ts-expect-error cats know no tricks
		db.store("pets").set({ kind: "cat", tricks: [] });
	};

	expectTypeOf(check).toBeFunction();
	expectTypeOf<NewRecord<{ text: string }>>().toEqualTypeOf<{ text: string }>();
});

test("mistakes are type errors", () => {
	const check = () => {
		const db = IndexedDBStorage.create<{ users: User }>({ name: "app", stores: { users: {} } });
		const users = db.store("users");

		// @ts-expect-error unknown store
		db.store("orders");
		// @ts-expect-error required field is missing
		users.set({ city: "Berlin" });
		// @ts-expect-error wrong type
		users.update(1, { age: "25" });

		// @ts-expect-error unknown field
		users.query((q) => q.where("cty", "Berlin"));
		// @ts-expect-error wrong type
		users.query((q) => q.where("age", "25"));
		// @ts-expect-error regex only works with text
		users.query((q) => q.where("age", /25/));
		// @ts-expect-error booleans have no range
		users.query((q) => q.between("active", false, true));
		// @ts-expect-error booleans can't be sorted
		users.query((q) => q.orderBy("active"));
		// @ts-expect-error only text can contain text
		users.query((q) => q.contains("age", "25"));

		// @ts-expect-error wrong type
		users.updateMany([1], { age: "25" });
		// @ts-expect-error a single key belongs into a list
		users.removeMany(1);
		// @ts-expect-error a number selects no records
		users.removeMany((q) => q.count());
	};

	// @ts-expect-error booleans can't be indexed
	const indexes: StoreSchema<User> = { indexes: ["active"] };
	// @ts-expect-error unknown field
	const unique: StoreSchema<User> = { unique: ["mail"] };
	// @ts-expect-error unknown field
	const key: StoreSchema<User> = { keyPath: "mail" };
	// @ts-expect-error unknown field in the list
	const keys: StoreSchema<User> = { keyPath: ["city", "mail"] };
	// @ts-expect-error booleans can't be a key
	const flag: StoreSchema<User> = { keyPath: "active" };

	expectTypeOf(check).toBeFunction();
	expectTypeOf([indexes, unique, key, keys, flag]).toBeArray();
});
