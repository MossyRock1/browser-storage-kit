/** Store options with plain field names, used internally. */
interface StoreOptions extends IDBObjectStoreParameters {
	indexes?: string[];
	unique?: string[];
	parse?: (record: unknown) => unknown;
}

/** Definition of a store, `T` is the type of its records. */
export interface StoreSchema<T> extends IDBObjectStoreParameters {
	/** Field that holds the key, or a list of fields, `id` by default. */
	keyPath?: KeyField<T> | KeyField<T>[];
	/** Generates missing keys, only on for `id` by default. */
	autoIncrement?: boolean;
	/** Fields to index, makes querying them faster. */
	indexes?: KeyField<T>[];
	/** Indexed fields whose values can only exist once per store. */
	unique?: KeyField<T>[];
	/** Checks a record before it's saved, throws if it's invalid. */
	parse?: (record: unknown) => NewRecord<T>;
}

/** A record before it's saved, its `id` can still be missing. */
export type NewRecord<T> = T extends { id: unknown } ? Omit<T, "id"> & Partial<Pick<T, "id">> : T;

/** Definition of a database and its stores. */
export interface DatabaseSchema<Records> {
	/** Name of the database. */
	name: string;
	/** Stores by name. */
	stores: { [K in keyof Records]: StoreSchema<Records[K]> };
}

/** The part of a database a store needs to connect. */
type DatabaseConnection = Pick<Database<unknown>, "name" | "open">;

/**
 * The value to search a field for.
 *
 * @example `string[]` turns into `string`
 */
type SearchValue<F> = F extends readonly (infer Entry)[] ? SearchValue<Entry> : F extends string ? F | RegExp : F;

/** The names of all fields with the given type of value. */
type FieldOf<T, Value> = {
	[K in keyof T & string]-?: Exclude<SearchValue<T[K]>, RegExp | null | undefined> extends Value ? K : never;
}[keyof T & string];

/** The names of all fields that the browser can use as a key. */
type KeyField<T> = FieldOf<T, string | number | Date>;

/** The value to limit a range with. */
type RangeValue<F> = Exclude<SearchValue<F>, RegExp | boolean | null | undefined>;

/** Turns records into the result of a query. */
interface Runnable<T, R> {
	run(records: T[]): R;
}

/** The records to change: a list of keys or a query. */
type Selection<T> = IDBValidKey[] | ((q: Query<T>) => Query<T>);

/** Compares text by the language of the browser. */
const collator = new Intl.Collator();

/**
 * Converts the request into a promise.
 *
 * Resolves on `result`, rejects on `error`.
 *
 * @param r The request to await.
 * @returns The request as a promise.
 */
function request<T>(r: IDBRequest<T>): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		r.onsuccess = () => resolve(r.result);
		r.onerror = (event) => {
			// otherwise the browser aborts the transaction before the error can be handled
			event.preventDefault();
			reject(r.error);
		};
	});
}

/**
 * Converts the transaction into a promise.
 *
 * Resolves on `complete`, rejects on `abort`.
 *
 * @param t The transaction to await.
 * @returns The transaction as a promise.
 */
function transaction(t: IDBTransaction): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		t.oncomplete = () => resolve();
		t.onabort = () => reject(t.error ?? new DOMException("[IndexedDB] Transaction aborted", "AbortError"));
	});
}

/**
 * Checks if a field matches the value.
 *
 * Lists match if any entry does, strings can be matched by regex.
 *
 * @param input Value of the field.
 * @param value Value to search for.
 * @returns The boolean result of the comparison.
 */
function equals(input: unknown, value: unknown): boolean {
	if (Array.isArray(input)) return input.some((i) => equals(i, value));
	if (input instanceof Date && value instanceof Date) {
		return input.getTime() === value.getTime();
	}
	if (value instanceof RegExp) {
		return typeof input === "string" && input.search(value) !== -1;
	}

	return input === value;
}

/**
 * Checks if a field contains the text, ignores upper and lower case.
 *
 * Lists match if any entry does.
 *
 * @param input Value of the field.
 * @param text Text to search for.
 * @returns The boolean result of the check.
 */
function containsText(input: unknown, text: string): boolean {
	if (Array.isArray(input)) return input.some((i) => containsText(i, text));

	return typeof input === "string" && input.toLowerCase().includes(text.toLowerCase());
}

/**
 * Checks if a field lies within the range.
 *
 * Lists match if any entry does.
 *
 * @param input Value of the field.
 * @param range Range to check against.
 * @returns The boolean result of the check.
 */
function isInRange(input: unknown, range: IDBKeyRange): boolean {
	if (Array.isArray(input)) return input.some((i) => isInRange(i, range));

	try {
		return range.includes(input);
	} catch {
		// input can't be a key, so it's in no range
		return false;
	}
}

/**
 * Creates a range, both limits are included.
 *
 * @param from Lower limit, open if missing.
 * @param to Upper limit, open if missing.
 * @returns The key range.
 */
function getRange(from: unknown, to: unknown): IDBKeyRange {
	if (to == null) return IDBKeyRange.lowerBound(from);
	if (from == null) return IDBKeyRange.upperBound(to);

	return IDBKeyRange.bound(from, to);
}

/**
 * Compares two values for sorting.
 *
 * Missing values always come last.
 *
 * @param a First value.
 * @param b Second value.
 * @param direction Sort direction.
 * @returns A negative number if `a` comes first, positive if `b` does, `0` if equal.
 */
function compare(a: unknown, b: unknown, direction: "asc" | "desc"): number {
	if (a == null && b == null) return 0;
	if (a == null) return 1; // a is missing: b comes first
	if (b == null) return -1; // b is missing: a comes first

	const isText = typeof a === "string" && typeof b === "string";
	const result = isText ? collator.compare(a, b) : indexedDB.cmp(a, b);

	return direction === "asc" ? result : -result;
}

/**
 * Checks if the store has an index for the field.
 *
 * A normal index doesn't count if the field has to be unique.
 *
 * @param objectStore The store to look in.
 * @param field The field the index belongs to.
 * @param isUnique Whether the field has to be unique.
 * @returns `true` if a fitting index exists.
 */
function hasIndex(objectStore: IDBObjectStore, field: string, isUnique: boolean): boolean {
	if (!objectStore.indexNames.contains(field)) return false;

	return !isUnique || objectStore.index(field).unique;
}

/**
 * Checks if the browser is missing the store or one of its indexes.
 *
 * @param store The store to look for.
 * @param db The open connection.
 * @returns `true` if an upgrade is needed.
 */
function isMissing(store: Store<unknown>, db: IDBDatabase): boolean {
	const { name, indexes, unique } = store;
	if (!db.objectStoreNames.contains(name)) return true;

	// index names can only be read through a transaction
	const objectStore = db.transaction(name).objectStore(name);

	return indexes.some((field) => !hasIndex(objectStore, field, unique.includes(field)));
}

/**
 * Creates the store and its indexes, skips what already exists.
 *
 * Only possible while an upgrade is running.
 *
 * @param store The store to create.
 * @param db The connection that is being upgraded.
 * @param tx The upgrade transaction.
 */
function createStore(store: Store<unknown>, db: IDBDatabase, tx: IDBTransaction): void {
	const { name, data, indexes, unique } = store;

	// an existing store can only be changed through the upgrade transaction
	const objectStore = db.objectStoreNames.contains(name) ? tx.objectStore(name) : db.createObjectStore(name, data);

	for (const field of indexes) {
		const isUnique = unique.includes(field);
		if (hasIndex(objectStore, field, isUnique)) continue;

		// an index can't be changed, only replaced
		if (objectStore.indexNames.contains(field)) objectStore.deleteIndex(field);

		objectStore.createIndex(field, field, { multiEntry: true, unique: isUnique });
	}
}

/**
 * Finds the unique field whose value belongs to another record.
 *
 * @param objectStore The store to look in.
 * @param record The record that couldn't be saved.
 * @returns The field name, `undefined` if no value is taken.
 */
async function findTakenField(objectStore: IDBObjectStore, record: Record<string, unknown>): Promise<string | undefined> {
	const { keyPath } = objectStore;
	const ownKey = Array.isArray(keyPath) ? keyPath.map((f) => record[f]) : record[keyPath!];

	for (const field of objectStore.indexNames) {
		const index = objectStore.index(field);
		if (!index.unique) continue;

		// a list has multiple values, each of them has to be unique
		for (const value of [record[field]].flat()) {
			if (!isKey(value)) continue;

			const key = await request(index.getKey(value));
			if (key === undefined) continue; // value is free
			if (!isKey(ownKey) || indexedDB.cmp(key, ownKey) !== 0) return field;
		}
	}
}

/** Checks if the browser can use the value as a key. */
function isKey(value: unknown): value is IDBValidKey {
	try {
		return Boolean(IDBKeyRange.only(value));
	} catch {
		return false;
	}
}

/**
 * Deletes a database and all its records.
 *
 * @param name Database name.
 */
async function deleteDatabase(name: string): Promise<void> {
	const r = indexedDB.deleteDatabase(name);

	r.onblocked = () => {
		console.warn(`[IndexedDB] Deletion of "${name}" is blocked. Close other tabs.`);
	};

	await request(r);
}

/** Thrown if another record already has the value of a unique field. */
export class UniqueError extends Error {
	/** The field with the taken value. */
	public readonly field: string;

	public constructor(store: string, field: string, cause: unknown) {
		super(`[IndexedDB] "${field}" must be unique in Store "${store}".`, { cause });
		this.name = "UniqueError";
		this.field = field;
	}
}

/** Collects the conditions, order and limit of a query. */
class Query<T> implements Runnable<T, T[]> {
	/** Conditions a record has to meet. */
	private readonly conditions: ((record: T) => boolean)[] = [];

	/** The indexable ranges by field name. */
	public readonly ranges = new Map<keyof T & string, IDBKeyRange>();

	/** Maximum number of records to return. */
	private max: number = Infinity;

	/** Compares two records, `null` keeps the order they were read in. */
	private order: ((a: T, b: T) => number) | null = null;

	/**
	 * Filter records by a function.
	 *
	 * @param condition Returns `true` for records to keep.
	 */
	public where(condition: (record: T) => boolean): this;

	/**
	 * Filter records by the value of a field.
	 *
	 * Lists match if any entry does, strings can be matched by regex.
	 *
	 * @param field Field name.
	 * @param value Value to search for.
	 */
	public where<K extends keyof T & string>(field: K, value: SearchValue<T[K]>): this;

	/** Saves the condition and, if possible, a range for the index. */
	public where(input: (keyof T & string) | ((record: T) => boolean), value?: unknown): this {
		if (typeof input === "function") {
			this.conditions.push(input);
		} else {
			this.conditions.push((record) => equals(record[input], value));

			try {
				this.ranges.set(input, IDBKeyRange.only(value));
			} catch {
				// value can't be a key, no range to save
			}
		}

		return this;
	}

	/**
	 * Filter records by a part of a text, ignores upper and lower case.
	 *
	 * Lists match if any entry does.
	 *
	 * @param field Field name.
	 * @param text Text to search for, doesn't filter if empty.
	 */
	public contains(field: FieldOf<T, string>, text: string): this {
		if (text) this.conditions.push((record) => containsText(record[field], text));

		return this;
	}

	/**
	 * Filter records by a range, both limits are included.
	 *
	 * Doesn't filter without any limit.
	 *
	 * @param field Field name.
	 * @param from Lower limit, `undefined` for none.
	 * @param to Upper limit, leave out for none.
	 */
	public between<K extends keyof T & string>(field: K, from: RangeValue<T[K]> | undefined, to?: RangeValue<T[K]>): this {
		if (from == null && to == null) return this;

		const range = getRange(from, to);

		this.ranges.set(field, range);
		this.conditions.push((record) => isInRange(record[field], range));

		return this;
	}

	/**
	 * Limit the number of records.
	 *
	 * @param count Maximum number of records, `undefined` for all.
	 */
	public limit(count: number | undefined): this {
		this.max = count ?? Infinity;

		return this;
	}

	/**
	 * Sort records by a field, missing values come last.
	 *
	 * Text is sorted by the language of the browser.
	 *
	 * @param field Field name.
	 * @param direction Sort direction, ascending by default.
	 */
	public orderBy(field: KeyField<T>, direction: "asc" | "desc" = "asc"): this {
		this.order = (a, b) => compare(a[field], b[field], direction);

		return this;
	}

	/** Return only the first record, `undefined` if there is none. */
	public first(): Runnable<T, T | undefined> {
		return { run: (records) => this.run(records)[0] };
	}

	/** Return only the number of records. */
	public count(): Runnable<T, number> {
		return { run: (records) => this.run(records).length };
	}

	/**
	 * Filter, sort and limit the records.
	 *
	 * @param records Records to query.
	 * @returns The matching records.
	 */
	public run(records: T[]): T[] {
		const matching = records.filter((record) => this.matches(record));

		if (this.order) matching.sort(this.order);

		return matching.slice(0, this.max);
	}

	/** Checks if the record meets all conditions. */
	private matches(record: T): boolean {
		return this.conditions.every((c) => c(record));
	}
}

/** Typed access to the records of a store. */
class Store<T> {
	/** Name of the store. */
	public readonly name: string;

	/** Key options, records are stored by `id` by default. */
	public readonly data: Required<IDBObjectStoreParameters>;

	/** All indexed fields, including the unique ones. */
	public readonly indexes: string[];

	/** Indexed fields whose values can only exist once. */
	public readonly unique: string[];

	/** Checks a record before it's saved. */
	private readonly parse: (record: unknown) => NewRecord<T>;

	/** Reference to the database the store belongs to. */
	private readonly database: DatabaseConnection;

	public constructor(name: string, data: StoreOptions, database: DatabaseConnection) {
		const keyPath = data.keyPath ?? "id";

		this.name = name;
		this.data = {
			keyPath,
			// other keys have a meaning, a generated number would be wrong
			autoIncrement: data.autoIncrement ?? keyPath === "id",
		};
		this.indexes = [...(data.indexes ?? []), ...(data.unique ?? [])];
		this.unique = data.unique ?? [];
		this.parse = (data.parse ?? ((record) => record)) as (record: unknown) => NewRecord<T>;
		this.database = database;
	}

	/**
	 * Store a record, replaces an existing one with the same key.
	 *
	 * @param value Record to store.
	 * @returns The key of the record.
	 */
	public async set(value: NewRecord<T>): Promise<IDBValidKey> {
		const [key] = await this.setMany([value]);

		return key;
	}

	/**
	 * Store multiple records, either all of them or none.
	 *
	 * @param values Records to store.
	 * @returns The keys of the records.
	 */
	public setMany(values: NewRecord<T>[]): Promise<IDBValidKey[]> {
		return this.withTransaction("readwrite", async (store) => {
			const keys: IDBValidKey[] = [];

			for (const value of values) {
				const record = this.parse(value);
				keys.push(await this.save(store, record, store.put(record)));
			}

			return keys;
		});
	}

	/**
	 * Change single fields of a record.
	 *
	 * @param key Record key.
	 * @param changes Fields to change.
	 * @returns The key of the record.
	 */
	public async update(key: IDBValidKey, changes: Partial<T>): Promise<IDBValidKey> {
		await this.updateMany([key], changes);

		return key;
	}

	/**
	 * Change single fields of multiple records, either all of them or none.
	 *
	 * @example
	 * ```ts
	 * users.updateMany([1, 2], { city: "Bonn" });
	 * users.updateMany((q) => q.where("city", "Berlin"), { city: "Bonn" });
	 * ```
	 *
	 * @param selection Record keys or a query.
	 * @param changes Fields to change.
	 * @returns The keys of the records.
	 */
	public updateMany(selection: Selection<T>, changes: Partial<T>): Promise<IDBValidKey[]> {
		// no this.get() then put because that would open two separate transactions.
		// this needs to happen in one unified transaction
		return this.withTransaction("readwrite", async (store) => {
			const keys = await this.findKeys(store, selection);

			for (const key of keys) {
				const cursor = await request(store.openCursor(key));

				if (!cursor) {
					throw new Error(`[IndexedDB] No record with "${key}" in Store "${this.name}".`);
				}

				// copies unchanged fields first, then merges with changed fields
				const record = this.parse({ ...cursor.value, ...changes });
				await this.save(store, record, cursor.update(record));
			}

			return keys;
		});
	}

	/**
	 * Fetch a record by key.
	 *
	 * @param key Record key.
	 * @returns The record, `undefined` if not found.
	 */
	public get(key: IDBValidKey): Promise<T | undefined> {
		return this.withRequest("readonly", (store) => store.get(key));
	}

	/** Fetch all records. */
	public getAll(): Promise<T[]> {
		return this.withRequest("readonly", (store) => store.getAll());
	}

	/**
	 * Delete a record by key.
	 *
	 * @param key Record key.
	 */
	public async remove(key: IDBValidKey): Promise<void> {
		await this.removeMany([key]);
	}

	/**
	 * Delete multiple records, either all of them or none.
	 *
	 * @example
	 * ```ts
	 * users.removeMany([1, 2]);
	 * users.removeMany((q) => q.where("city", "Berlin"));
	 * ```
	 *
	 * @param selection Record keys or a query.
	 */
	public removeMany(selection: Selection<T>): Promise<void> {
		return this.withTransaction("readwrite", async (store) => {
			for (const key of await this.findKeys(store, selection)) {
				await request(store.delete(key));
			}
		});
	}

	/** Delete all records. */
	public async clear(): Promise<void> {
		await this.withRequest("readwrite", (store) => store.clear());
	}

	/**
	 * Checks whether a record exists.
	 *
	 * @param key Record key.
	 * @returns The boolean result of the lookup.
	 */
	public async exists(key: IDBValidKey): Promise<boolean> {
		const count = await this.withRequest("readonly", (store) => store.count(key));

		return count > 0;
	}

	/**
	 * Search, sort and limit records.
	 *
	 * @example
	 * ```ts
	 * users.query((q) => q.where("city", "Berlin").orderBy("age"));
	 * users.query((q) => q.between("age", 18, 30).first());
	 * ```
	 *
	 * @param build Builds the query.
	 * @returns The matching records, or the result of `first()` or `count()`.
	 */
	public async query<R>(build: (q: Query<T>) => Runnable<T, R>): Promise<R> {
		const q = new Query<T>();
		const query = build(q);
		const records = await this.read(q.ranges);

		return query.run(records);
	}

	/** Reads with an index if one fits, otherwise reads all records. */
	private async read(ranges: Query<T>["ranges"]): Promise<T[]> {
		const match = [...ranges].find(([field]) => this.indexes.includes(field));
		if (!match) return this.getAll(); // no index fits: read everything

		const [field, range] = match;

		const records = await this.withRequest<T[]>("readonly", (store) => store.index(field).getAll(range));

		// both limits are the same for exact values
		const isRange = range.lower !== range.upper;
		const hasLists = records.some((record) => Array.isArray(record[field]));

		// a range can find the same list more than once, so read everything instead
		return isRange && hasLists ? this.getAll() : records;
	}

	/** Returns the given keys, or the keys of all records the query finds. */
	private async findKeys(store: IDBObjectStore, selection: Selection<T>): Promise<IDBValidKey[]> {
		if (Array.isArray(selection)) return selection;

		// both lists have the same order
		const records: T[] = await request(store.getAll());
		const keys = await request(store.getAllKeys());
		const keyByRecord = new Map(records.map((record, i) => [record, keys[i]]));

		return selection(new Query<T>())
			.run(records)
			.map((record) => keyByRecord.get(record)!);
	}

	/** Waits until a record is saved, names the field if a unique value is taken. */
	private async save(store: IDBObjectStore, record: NewRecord<T>, saving: IDBRequest<IDBValidKey>): Promise<IDBValidKey> {
		try {
			return await request(saving);
		} catch (error) {
			if ((error as DOMException).name !== "ConstraintError") throw error;

			const field = await findTakenField(store, record as Record<string, unknown>);

			throw field ? new UniqueError(this.name, field, error) : error;
		}
	}

	/** Runs a single request inside its own transaction. */
	private withRequest<R>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<R>): Promise<R> {
		return this.withTransaction(mode, (store) => request(action(store)));
	}

	/**
	 * Runs the action inside a transaction, aborts it on error.
	 *
	 * @param mode Access mode.
	 * @param action Work to do with the store.
	 * @returns The result of the action, once saved.
	 */
	private async withTransaction<R>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => Promise<R>): Promise<R> {
		const connection = await this.database.open();
		const tx = connection.transaction(this.name, mode);
		const work = action(tx.objectStore(this.name)).catch((error) => {
			try {
				tx.abort();
			} catch {
				// transaction has already finished, nothing to abort
			}

			throw error;
		});

		const [result] = await Promise.all([work, transaction(tx)]);

		return result;
	}
}

/** Holds the connection and the stores of a database. */
class Database<Records> {
	/** Name of the database. */
	public readonly name: string;

	/** Stores by name. */
	private readonly stores = new Map<string, Store<unknown>>();

	/** The shared connection, `null` if closed. */
	private promise: Promise<IDBDatabase> | null = null;

	public constructor(name: string, stores: DatabaseSchema<Records>["stores"]) {
		this.name = name;

		for (const [storeName, storeOptions] of Object.entries<StoreOptions>(stores)) {
			this.stores.set(storeName, new Store(storeName, storeOptions, this));
		}
	}

	/**
	 * Opens the connection or reuses the existing one.
	 *
	 * Called automatically upon reading or writing records.
	 */
	public open(): Promise<IDBDatabase> {
		// there already exists a connection, use it
		if (this.promise) return this.promise;

		this.promise = this.connect().catch((error) => {
			this.promise = null;

			throw error;
		});

		return this.promise;
	}

	/** Closes the connection, reopens upon the next access. */
	public async close(): Promise<void> {
		// no connection, nothing to do
		if (!this.promise) return;

		const pending = this.promise;

		// reset first, so open() doesn't reuse the closing connection
		this.promise = null;

		try {
			(await pending).close();
		} catch {
			// opening failed, no connection to close
		}
	}

	/** Deletes the database and all its records, creates it again upon the next access. */
	public async remove(): Promise<void> {
		await this.close();
		await deleteDatabase(this.name);
	}

	/**
	 * Get a store by name.
	 *
	 * @param name Store name.
	 * @returns The store.
	 */
	public store<K extends keyof Records & string>(name: K): Store<Records[K]> {
		const search = this.stores.get(name);
		if (!search) {
			throw new Error(`[IndexedDB] Store "${name}" inside Database "${this.name}" could not be found.`);
		}

		return search as Store<Records[K]>;
	}

	/**
	 * Connects to the database, upgrades it if stores or indexes are missing.
	 *
	 * @param version Version to open, the current one by default.
	 * @returns The open connection.
	 */
	private async connect(version?: number): Promise<IDBDatabase> {
		const r = indexedDB.open(this.name, version);
		let upgrade: IDBTransaction | null = null;

		r.onupgradeneeded = () => {
			upgrade = r.transaction!; // always set while an upgrade is running

			for (const store of this.stores.values()) createStore(store, r.result, upgrade);
		};
		r.onblocked = () => {
			console.warn(`[IndexedDB] Upgrade of Database "${this.name}" is blocked. Close other tabs.`);
		};

		const connection = await request(r).catch((error) => {
			// the request only knows that the upgrade was aborted, not why
			const cause = upgrade?.error;
			if (!cause) throw error;

			throw new Error(`[IndexedDB] Upgrade of Database "${this.name}" failed: ${cause.message}`, { cause });
		});
		const needsUpgrade = [...this.stores.values()].some((store) => isMissing(store, connection));

		// reconnect with higher version and create missing stores and indexes
		if (needsUpgrade) {
			connection.close();

			return this.connect(connection.version + 1);
		}

		// another tab wants to upgrade or delete, don't block it
		connection.onversionchange = () => this.close();
		connection.onclose = () => (this.promise = null);

		return connection;
	}
}

/**
 * Typed interface for the IndexedDB API.
 *
 * Databases, stores and indexes are created automatically.
 *
 * @example
 * ```ts
 * const db = IndexedDBStorage.create<{ users: User }>({
 * 	name: "app",
 * 	stores: { users: { indexes: ["city"], unique: ["email"] } },
 * });
 *
 * const id = await db.store("users").set({ name: "Ana", city: "Berlin" });
 * await db.store("users").get(id); // { id: 1, name: "Ana", city: "Berlin" }
 * await db.store("users").query((q) => q.where("city", "Berlin").count()); // 1
 * ```
 */
export class IndexedDBStorage {
	/** Created databases by name. */
	private static readonly databases = new Map<string, Database<unknown>>();

	/**
	 * Create a database, connects upon first access.
	 *
	 * @param schema Name and stores of the database.
	 * @returns The database.
	 */
	public static create<Records>(schema: DatabaseSchema<Records>): Database<Records> {
		const { name, stores } = schema;

		if (IndexedDBStorage.databases.has(name)) {
			throw new Error(`[IndexedDB] Database "${name}" already exists and cannot be created.`);
		}

		const database = new Database<Records>(name, stores);
		IndexedDBStorage.databases.set(name, database as Database<unknown>);

		return database;
	}

	/**
	 * Delete a database and all its records, its name can be used again.
	 *
	 * @param name Database name.
	 */
	public static async remove(name: string): Promise<void> {
		const database = IndexedDBStorage.databases.get(name);

		IndexedDBStorage.databases.delete(name);
		await database?.close();
		await deleteDatabase(name);
	}

	/**
	 * Get a created database by name.
	 *
	 * @param name Database name.
	 * @returns The database.
	 */
	public static database(name: string): Database<unknown> {
		const search = IndexedDBStorage.databases.get(name);
		if (!search) {
			throw new Error(`[IndexedDB] Database "${name}" could not be found.`);
		}

		return search;
	}
}

export type { Query, Store, Database };
