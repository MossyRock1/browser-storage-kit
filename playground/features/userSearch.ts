import { WebStorage } from "../../src";
import { createField } from "../utils/components/field";
import { DEFAULT_SORT, STORAGE_KEYS } from "../utils/constants";
import { userStore } from "../utils/db";
import { splitSkills, USER_FIELDS, type User } from "../utils/user";
import { showPage, showUsers } from "./userTable";

// SHARED
/** The fields that are searched by a range. */
const RANGE_FIELDS = ["id", "age"] as const;
type RangeField = (typeof RANGE_FIELDS)[number];

/** Two limits, both are included. */
interface Range {
	from: number;
	to: number;
}
/** Everything that can be searched for. */
interface Search extends Omit<User, RangeField>, Record<RangeField, Range> {
	sort: keyof User;
	limit: number | undefined; // undefined: all users
}
/** The typed text of all fields, by field name. */
type Input = Record<string, string>;

const form = document.querySelector<HTMLFormElement>("[data-feature='user-search']")!;

// FIELDS
const ctnFields = form.querySelector<HTMLDivElement>("[data-feature='fields']")!;

const fields = USER_FIELDS.filter(({ name }) => name !== "age"); // age is a range

// MAX
/** The "to" fields, they can't be higher than the highest value in the database. */
const iptMax: Record<RangeField, HTMLInputElement> = {
	id: form.querySelector<HTMLInputElement>("[name='id-to']")!,
	age: form.querySelector<HTMLInputElement>("[name='age-to']")!,
};

/** Reads the highest value of a field, 0 if there are no users. */
const getMax = async (field: RangeField): Promise<number> => {
	const user = await userStore.query((q) => q.orderBy(field, "desc").first());

	return user?.[field] ?? 0;
};
/** Sets the "to" fields to the highest values, lower ones typed by the user stay. */
const updateMax = async (): Promise<void> => {
	for (const field of RANGE_FIELDS) {
		const max = await getMax(field);
		const input = iptMax[field];
		const isTyped = input.value !== input.max;

		input.value = String(isTyped ? Math.min(Number(input.value || max), max) : max);
		input.max = String(max);
		removeLimit(input.name, max);
	}
};
/** Removes a limit of the last search if no user is above it, so new users are found. */
const removeLimit = (name: string, max: number): void => {
	const input = getLastSearch();
	if (!input[name] || Number(input[name]) < max) return;

	delete input[name];
	WebStorage.session.set(STORAGE_KEYS.lastSearch, input);
};

// INPUT
/** Reads the typed input, without the maximums from the database. */
const getInput = (): Input => {
	const input = Object.fromEntries(new FormData(form)) as Input;

	for (const { name, value, max } of Object.values(iptMax)) {
		if (value === max) delete input[name];
	}

	return input;
};
/** Turns the input into a search, empty fields don't limit anything. */
const getSearch = (input: Input): Search => {
	const getText = (name: string): string => (input[name] ?? "").trim();
	const getRange = (field: RangeField): Range => {
		const from = Number(getText(`${field}-from`));
		const to = Number(getText(`${field}-to`) || Infinity);

		return { from: Math.min(from, to), to: Math.max(from, to) }; // works in any order
	};

	return {
		id: getRange("id"),
		name: getText("name"),
		city: getText("city"),
		age: getRange("age"),
		email: getText("email"),
		skills: splitSkills(getText("skills")),
		sort: (getText("sort") || DEFAULT_SORT) as Search["sort"],
		limit: Number(getText("limit")) || undefined,
	};
};
/** Remembers the typed input, even if it's not searched for. */
const saveInput = (): void => {
	WebStorage.session.set(STORAGE_KEYS.searchInput, getInput());
};
/** Fills the form with the remembered input. */
const restoreInput = (): void => {
	const input = WebStorage.session.get<Input>(STORAGE_KEYS.searchInput);
	if (!input) return;

	for (const [name, value] of Object.entries(input)) {
		const iptField = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name='${name}']`);
		if (iptField) iptField.value = value;
	}
};

// RESULTS
/** The input of the last search, empty if there was none. */
const getLastSearch = (): Input => WebStorage.session.get<Input>(STORAGE_KEYS.lastSearch) ?? {};

/** Finds all users that match the search. */
const findUsers = ({ id, name, city, age, email, skills, sort, limit }: Search): Promise<User[]> => {
	return userStore.query((q) => {
		for (const skill of skills) q.contains("skills", skill); // users need all of them

		return q
			.contains("name", name)
			.contains("city", city)
			.contains("email", email)
			.between("id", id.from, id.to)
			.between("age", age.from, age.to)
			.orderBy(sort)
			.limit(limit);
	});
};
/** Runs the last search again and shows the matching users. */
export const runSearch = async (): Promise<void> => {
	await updateMax(); // users could have changed

	showUsers(await findUsers(getSearch(getLastSearch())));
};

export function initUserSearch(): void {
	for (const { text, ...props } of fields) ctnFields.append(createField(text, { ...props, type: "text" }));
	restoreInput();
	runSearch();

	form.addEventListener("input", saveInput);
	form.addEventListener("submit", (event: SubmitEvent) => {
		event.preventDefault();

		WebStorage.session.set(STORAGE_KEYS.lastSearch, getInput());
		showPage(1); // a new search starts at the beginning
		runSearch();
	});
}
