import { afterEach, describe, expect, test, vi } from "vitest";
import { WebStorage } from "../src";

afterEach(() => {
	vi.restoreAllMocks();
	localStorage.clear();
	sessionStorage.clear();
});

describe.each([
	{ name: "local", storage: WebStorage.local, area: localStorage },
	{ name: "session", storage: WebStorage.session, area: sessionStorage },
])("$name", ({ name, storage, area }) => {
	test.each([
		["text", "dark"],
		["empty text", ""],
		["zero", 0],
		["false", false],
		["null", null],
		["list", [1, "two", null]],
		["object", { theme: "dark", nested: { volume: 14 } }],
	])("returns the saved value: %s", (_, value) => {
		storage.set("key", value);

		expect(storage.get("key")).toEqual(value);
	});

	test("saves as JSON in the right area", () => {
		storage.set("key", { a: 1 });

		expect(area.getItem("key")).toBe('{"a":1}');
		expect(localStorage.length + sessionStorage.length).toBe(1);
	});

	test("replaces an existing value", () => {
		storage.set("key", { a: 1, b: 2 });
		storage.set("key", { a: 3 });

		expect(storage.get("key")).toEqual({ a: 3 });
	});

	test("returns dates as text, because JSON has none", () => {
		storage.set("key", new Date(0));

		expect(storage.get("key")).toBe("1970-01-01T00:00:00.000Z");
	});

	test("returns undefined for a missing value", () => {
		expect(storage.get("key")).toBeUndefined();
	});

	test("returns undefined after saving undefined", () => {
		storage.set("key", undefined);

		expect(storage.get("key")).toBeUndefined();
		expect(storage.exists("key")).toBe(false);
	});

	test("removes the old value when saving undefined", () => {
		storage.set("key", "dark");
		storage.set("other", "light");
		storage.set("key", undefined);

		expect(storage.get("key")).toBeUndefined();
		expect(area.getItem("key")).toBeNull();
		expect(storage.get("other")).toBe("light");
	});

	test("accepts keys that exist on every object", () => {
		expect(storage.get("toString")).toBeUndefined();
		storage.set("length", 5);

		expect(storage.get("length")).toBe(5);
	});

	test("exists: true for falsy values, false for null and missing ones", () => {
		storage.set("zero", 0);
		storage.set("false", false);
		storage.set("empty", "");
		storage.set("null", null);

		expect(["zero", "false", "empty"].every((key) => storage.exists(key))).toBe(true);
		expect(storage.exists("null")).toBe(false);
		expect(storage.exists("missing")).toBe(false);
	});

	test("remove: only removes the given key", () => {
		storage.set("a", 1);
		storage.set("b", 2);
		storage.remove("a");
		storage.remove("missing");

		expect(storage.get("a")).toBeUndefined();
		expect(storage.get("b")).toBe(2);
	});

	test("throws for broken JSON and keeps the original error", () => {
		area.setItem("key", "{broken");

		expect(() => storage.get("key")).toThrow('Failed to fetch value of "key"');
		expect(() => storage.get("key")).toThrow(expect.objectContaining({ cause: expect.any(SyntaxError) }));
	});

	test("throws for circular objects and keeps the old value", () => {
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		storage.set("key", "old");

		expect(() => storage.set("key", circular)).toThrow('Failed to set "key"');
		expect(storage.get("key")).toBe("old");
	});

	test("throws if the storage is full and keeps the old value", () => {
		storage.set("key", "old");

		expect(() => storage.set("key", "x".repeat(6_000_000))).toThrow(
			expect.objectContaining({
				message: '[Web Storage] Failed to set "key".',
				cause: expect.objectContaining({ name: "QuotaExceededError" }),
			})
		);
		expect(storage.get("key")).toBe("old");
	});

	test("throws if the browser denies access", () => {
		vi.spyOn(window, `${name as "local" | "session"}Storage`, "get").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		const message = `Failed to access ${name} storage`;

		expect(() => storage.get("key")).toThrow(message);
		expect(() => storage.set("key", 1)).toThrow(message);
		expect(() => storage.remove("key")).toThrow(message);
	});
});
