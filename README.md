# browser-storage-kit

[![npm](https://img.shields.io/npm/v/browser-storage-kit)](https://www.npmjs.com/package/browser-storage-kit)

Typed wrappers for IndexedDB and Web Storage.

- **No version numbers:** new stores and indexes are added automatically.
- **Typed queries:** search, sort and limit records by any field.
- **Records are plain objects:** the key lives inside the record.

## Install

```bash
npm install browser-storage-kit
```

## Import

Import both classes from the package, or only the one you need:

```ts
import { IndexedDBStorage, WebStorage } from "browser-storage-kit";

import { IndexedDBStorage } from "browser-storage-kit/indexeddb";
import { WebStorage } from "browser-storage-kit/webstorage";
```

## IndexedDB

Create the database once and import it wherever you need it:

```ts
// db.ts
import { IndexedDBStorage } from "browser-storage-kit";

interface User {
	id: number; // generated, can be left out when saving
	name: string;
	city?: string;
	age?: number;
	email?: string;
	tags?: string[];
}

export const db = IndexedDBStorage.create<{ users: User }>({
	name: "app",
	stores: { users: { indexes: ["city", "age"], unique: ["email"] } },
});
```

### Single records

```ts
import { db } from "./db";

const users = db.store("users");

const id = await users.set({ name: "Ana", city: "Berlin", age: 25 });

await users.get(id); // { id: 1, name: "Ana", city: "Berlin", age: 25 }
await users.update(id, { city: "Bonn" }); // keeps all other fields
await users.exists(id); // true
await users.getAll();
await users.remove(id);
await users.clear();
```

### Multiple records

Each call changes either all records or none. `updateMany()` and `removeMany()` accept a list of keys or a query:

```ts
await users.setMany([{ name: "Ben" }, { name: "Cem" }]); // [2, 3]

await users.updateMany([2, 3], { city: "Bonn" });
await users.updateMany((q) => q.where("city", "Berlin"), { city: "Bonn" });

await users.removeMany([2, 3]);
await users.removeMany((q) => q.between("age", 18, 30));
```

### Queries

```ts
await users.query((q) => q.where("city", "Berlin")); // exact value, case-sensitive
await users.query((q) => q.where("city", /^Ber/)); // starts with "Ber"
await users.query((q) => q.where("tags", "vue")); // any entry of the list
await users.query((q) => q.where((user) => user.name.length > 3));

await users.query((q) => q.contains("city", "ber")); // "Berlin", "Bern", "Nürnberg"
await users.query((q) => q.contains("tags", "vu")); // any entry of the list
await users.query((q) => q.contains("tags", "vue").contains("tags", "ts")); // both tags
await users.query((q) => q.contains("name", "")); // everyone, empty text doesn't filter

await users.query((q) => q.between("age", 18, 30)); // 18 and 30 included
await users.query((q) => q.between("age", 18)); // 18 and older
await users.query((q) => q.between("age", undefined, 30)); // 30 and younger

await users.query((q) => q.where("city", "Berlin").orderBy("age", "desc").limit(10));

// first() and count() come last, they return a single result instead of a list
await users.query((q) => q.orderBy("age").first()); // the youngest user, undefined if there is none
await users.query((q) => q.where("city", "Berlin").count()); // number of users in Berlin
```

`where()` compares the exact value, `contains()` finds parts of a text and ignores upper and lower case. With multiple conditions, a record has to match all of them.

Empty input of a search form can be passed on as it is: `contains()` with an empty text, `between()` without limits and `limit(undefined)` don't filter anything. `-Infinity` and `Infinity` work as limits too, but only find records that have a value.

### Store options

| Option          | Default | Description                                            |
| --------------- | ------- | ------------------------------------------------------ |
| `indexes`       | none    | Fields to index, makes exact values and ranges faster. |
| `unique`        | none    | Indexed fields whose values can only exist once.       |
| `parse`         | none    | Checks a record before it's saved.                     |
| `keyPath`       | `"id"`  | Field that holds the key, or a list of fields.         |
| `autoIncrement` | `true`  | Generates missing keys, `false` for any other key.     |

Every field can be queried, with or without an index. Only exact values and ranges use it, all other conditions check every record:

| Condition                                   | Uses the index |
| ------------------------------------------- | -------------- |
| `where("city", "Berlin")`                   | yes            |
| `between("age", 18, 30)`                    | yes            |
| `where("city", /^Ber/)`, `where(() => ...)` | no             |
| `contains("city", "ber")`                   | no             |

One condition with an index is enough: `between("age", 18, 30).contains("city", "ber")` only checks the records from 18 to 30.

Missing keys are only generated for `id`. Any other key has to be part of the record, unless `autoIncrement` is turned on:

```ts
stores: {
	countries: { keyPath: "code" }, // a missing code throws an error
	orders: { keyPath: "number", autoIncrement: true }, // 1, 2, 3, ...
}
```

### Checking records

`parse` runs whenever a record is saved or updated. It returns the record to save or throws an error:

```ts
import type { NewRecord } from "browser-storage-kit";

// the id is still missing in new records
function parseUser(record: unknown): NewRecord<User> {
	const user = record as NewRecord<User>;
	if (typeof user.name !== "string") throw new TypeError("name must be a string");

	return user;
}

IndexedDBStorage.create<{ users: User }>({
	name: "app",
	stores: { users: { parse: parseUser } },
});
```

Keep the key in the returned record, otherwise it's saved as a new one.

### Handling errors

Saving a value that another record already has in a `unique` field throws a `UniqueError`:

```ts
import { UniqueError } from "browser-storage-kit";

try {
	await users.set({ name: "Ben", email: "ana@example.com" });
} catch (error) {
	if (!(error instanceof UniqueError)) throw error;

	console.log(`This ${error.field} is already taken.`); // This email is already taken.
}
```

### Closing and deleting

```ts
await db.close(); // opens again upon the next access
await db.remove(); // deletes all records, created again upon the next access
await IndexedDBStorage.remove("app"); // deletes any database by name, the name can be used again
```

### Good to know

- Without `orderBy()`, the order of the records isn't guaranteed.
- `orderBy()` sorts text by the language of the browser: "ana" comes before "Zoe". `between()` compares it strictly, capital letters come first.
- Creating a database with the same name twice throws an error.
- Stores and indexes are never removed automatically, so a `unique` field stays unique.
- `keyPath` and `autoIncrement` of an existing store can't be changed.
- Adding `unique` fails if the saved records already contain duplicates. The error names the reason.

## Web Storage

Values are stored as JSON:

```ts
import { WebStorage } from "browser-storage-kit";

WebStorage.local.set("settings", { theme: "dark" }); // kept across browser sessions
WebStorage.local.get<{ theme: string }>("settings"); // { theme: "dark" }
WebStorage.local.exists("settings"); // true
WebStorage.local.remove("settings");

WebStorage.session.set("tab", "home"); // cleared upon closing the tab
```

JSON doesn't know every value: dates come back as text, `Infinity` and `NaN` as `null`.

## Development

```bash
npm install
npm run playground # test environment
npm test # needs Google Chrome
npm run typecheck
npm run build
```

## License

[MIT](LICENSE)
