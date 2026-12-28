/** Available area scopes determining how long the storage lasts. */
type Area = "local" | "session";

/**
 * Typed interface for the Web Storage API.
 * Accessible through the `local` or `session` instance.
 *
 * Values are JSON-serialized.
 *
 * @example
 * ```ts
 * WebStorage.local.set("app:font-size", 14);
 * WebStorage.local.get("app:font-size"); // 14
 * WebStorage.local.set("app:settings", { theme: "dark", volume: 14 });
 * WebStorage.local.remove("app:settings");
 * WebStorage.session.exists("app:font-size") // false
 * ```
 */
export class WebStorage {
	/** Use of `window.localStorage`: kept across browser sessions. */
	public static readonly local = new WebStorage("local");

	/** Use of `window.sessionStorage`: cleared upon closing the tab. */
	public static readonly session = new WebStorage("session");

	/** Storage area: either `local` or `session` */
	private readonly area: Area;

	private constructor(area: Area) {
		this.area = area;
	}

	/**
	 * Store a value by key (JSON-serialized).
	 *
	 * @param key Storage key.
	 * @param value Value to store, `undefined` removes the key.
	 */
	public set<T>(key: string, value: T): void {
		// JSON has no undefined
		if (value === undefined) return this.remove(key);

		const storage = this.getArea;
		if (!storage) return;

		try {
			storage.setItem(key, JSON.stringify(value));
		} catch (error) {
			throw new Error(`[Web Storage] Failed to set "${key}".`, {
				cause: error,
			});
		}
	}

	/**
	 * Fetch a stored value by key.
	 *
	 * @param key Storage key.
	 * @returns The stored value.
	 */
	public get<T>(key: string): T | undefined {
		const item = this.getArea?.getItem(key);
		if (!item) return;

		try {
			return JSON.parse(item) as T;
		} catch (error) {
			throw new Error(`[Web Storage] Failed to fetch value of "${key}".`, {
				cause: error,
			});
		}
	}

	/**
	 * Delete a value by key.
	 *
	 * @param key Storage key.
	 */
	public remove(key: string): void {
		const storage = this.getArea;
		if (!storage) return;

		try {
			storage.removeItem(key);
		} catch (error) {
			throw new Error(`[Web Storage] Failed to remove "${key}".`, {
				cause: error,
			});
		}
	}

	/**
	 * Checks whether a value by key can be retrieved and parsed.
	 *
	 * @param key Storage key.
	 * @returns The boolean result of the lookup.
	 */
	public exists<T>(key: string): boolean {
		return this.get<T>(key) != null;
	}

	/** Checks if the instance is `local` or `session` and returns the appropriate Web Storage interface. */
	private get getArea(): Storage | undefined {
		if (typeof window === "undefined") return;

		try {
			return this.area === "local" ? window.localStorage : window.sessionStorage;
		} catch (error) {
			throw new Error(`[Web Storage] Failed to access ${this.area} storage.`, {
				cause: error,
			});
		}
	}
}
