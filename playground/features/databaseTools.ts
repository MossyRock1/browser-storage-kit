import { DEFAULT_SKILLS, SAMPLE_COUNT } from "../utils/constants";
import { db, userStore } from "../utils/db";
import type { NewUser } from "../utils/user";
import { showMessage } from "./message";
import { runSearch } from "./userSearch";

const ctnTools = document.querySelector<HTMLDivElement>("[data-feature='database-tools']")!;
const txtVersion = ctnTools.querySelector<HTMLParagraphElement>("[data-ref='txt-version']")!;
const btnSamples = ctnTools.querySelector<HTMLButtonElement>("[data-ref='btn-samples']")!;
const btnClear = ctnTools.querySelector<HTMLButtonElement>("[data-ref='btn-clear']")!;
const btnDelete = ctnTools.querySelector<HTMLButtonElement>("[data-ref='btn-delete']")!;

// VERSION
/** Shows the current version of the database. */
const showVersion = async (): Promise<void> => {
	const { version } = await db.open();

	txtVersion.textContent = `Version ${version}`;
};

// SAMPLES
const SAMPLE_NAMES = ["Ana", "Ben", "Cem", "Dana", "Emil", "Finn", "Greta", "Hana"];
const SAMPLE_CITIES = ["Berlin", "Bonn", "Hamburg", "Munich"];

/** Picks a random entry of a list. */
const pick = (list: string[]): string => list[Math.floor(Math.random() * list.length)]!;

/** Creates a random user. */
const createSample = (): NewUser => {
	const name = pick(SAMPLE_NAMES);
	const code = crypto.randomUUID().slice(0, 8); // the email has to be unique

	return {
		name,
		city: pick(SAMPLE_CITIES),
		age: 18 + Math.floor(Math.random() * 50), // 18 to 67
		email: `${name.toLowerCase()}-${code}@example.com`,
		skills: [pick(DEFAULT_SKILLS)],
	};
};

// ACTIONS
/** Adds some random users. */
const addSamples = async (): Promise<void> => {
	const samples = Array.from({ length: SAMPLE_COUNT }, createSample);

	await userStore.setMany(samples);
	runSearch();
	showMessage(`${SAMPLE_COUNT} users were added.`);
};
/** Deletes all users after asking, the database stays. */
const clearUsers = async (): Promise<void> => {
	if (!confirm("Delete all users?")) return;

	await userStore.clear();
	runSearch();
	showMessage("All users were deleted.");
};
/** Deletes the whole database after asking. */
const deleteDatabase = async (): Promise<void> => {
	if (!confirm("Delete the database with all users?")) return;

	await db.remove();
	await showVersion(); // creates a new, empty database
	runSearch();
	showMessage("The database was deleted, a new one was created.");
};

export function initDatabaseTools(): void {
	showVersion();

	btnSamples.addEventListener("click", addSamples);
	btnClear.addEventListener("click", clearUsers);
	btnDelete.addEventListener("click", deleteDatabase);
}
