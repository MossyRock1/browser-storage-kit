import { createIconButton } from "../utils/components/buttonIcon";
import { PAGE_SIZE } from "../utils/constants";
import { userStore } from "../utils/db";
import { readUser, splitSkills, USER_FIELDS, type NewUser, type User } from "../utils/user";
import { showMessage } from "./message";

// SHARED
const form = document.querySelector<HTMLFormElement>("[data-feature='user-table']")!;
const ctnHeaders = form.querySelector<HTMLTableRowElement>("[data-ref='ctn-headers']")!;
const ctnRows = form.querySelector<HTMLTableSectionElement>("[data-ref='ctn-rows']")!;
const txtEmpty = form.querySelector<HTMLParagraphElement>("[data-ref='txt-empty']")!;

let shownUsers: User[] = [];
let editedId: User["id"] | undefined; // undefined: no row is edited
let onChange: () => void; // called after a user was changed or deleted

// PAGING
const ctnPaging = form.querySelector<HTMLDivElement>("[data-feature='paging']")!;
const btnPrevious = ctnPaging.querySelector<HTMLButtonElement>("[data-ref='btn-previous']")!;
const txtPage = ctnPaging.querySelector<HTMLSpanElement>("[data-ref='txt-page']")!;
const btnNext = ctnPaging.querySelector<HTMLButtonElement>("[data-ref='btn-next']")!;

let page = 1;

/** Number of pages, at least one. */
const getPageCount = (): number => Math.max(1, Math.ceil(shownUsers.length / PAGE_SIZE));
/** The users on the current page. */
const getPageUsers = (): User[] => shownUsers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
/** Updates the page number and buttons, hidden if there's only one page. */
const renderPaging = (): void => {
	const count = getPageCount();

	ctnPaging.hidden = count === 1;
	txtPage.textContent = `Page ${page} of ${count}`;
	btnPrevious.disabled = page === 1;
	btnNext.disabled = page === count;
};
/** Switches to another page. */
export const showPage = (newPage: number): void => {
	page = newPage;
	stopEditing();
};

// ROWS
/** Turns a value into text, skills are separated by commas. */
const toText = (value: string | number | string[]): string => (Array.isArray(value) ? value.join(", ") : String(value));
/** Creates the header of a column. */
const createHeader = (text: string): void => {
	const header = document.createElement("th");

	header.scope = "col";
	header.textContent = text;
	ctnHeaders.append(header);
};
/** Creates a row that shows a user. */
const createRow = (user: User): HTMLTableRowElement => {
	const row = document.createElement("tr");

	row.insertCell().textContent = String(user.id);
	for (const { name } of USER_FIELDS) row.insertCell().textContent = toText(user[name]);

	row.insertCell().append(
		createIconButton("fa-pen", { title: `edit ${user.name}`, className: "btn-icon -ml-2", onclick: () => editRow(user.id) }),
		createIconButton("fa-trash", { title: `delete ${user.name}`, className: "btn-icon text-danger", onclick: () => deleteUser(user) })
	);

	return row;
};
/** Creates a row with inputs to edit a user. */
const createEditRow = (user: User): HTMLTableRowElement => {
	const row = document.createElement("tr");

	row.insertCell().textContent = String(user.id); // can't be edited
	for (const { text, name, type } of USER_FIELDS) {
		const input = document.createElement("input");
		const required = name !== "skills";

		Object.assign(input, { type, name, required, value: toText(user[name]), ariaLabel: text, className: "input w-full" });
		row.insertCell().append(input);
	}

	row.insertCell().append(
		createIconButton("fa-check", { title: "save", className: "btn-icon -ml-2 text-success", type: "submit" }),
		createIconButton("fa-xmark", { title: "cancel", className: "btn-icon", onclick: stopEditing })
	);

	return row;
};
/** Creates all rows of the page again, the edited one with inputs. */
const renderRows = (): void => {
	const rows = getPageUsers().map((user) => (user.id === editedId ? createEditRow(user) : createRow(user)));

	ctnRows.replaceChildren(...rows);
	txtEmpty.hidden = rows.length > 0;
	renderPaging();
};
/** Shows the given users, replaces the ones shown before. */
export const showUsers = (users: User[]): void => {
	shownUsers = users;
	showPage(Math.min(page, getPageCount())); // the last page could be gone
};

// ACTIONS
/** Turns the row of a user into inputs, only one row at a time. */
const editRow = (id: User["id"]): void => {
	editedId = id;
	renderRows();
	ctnRows.querySelector("input")?.focus();
};
/** Turns the inputs back into a normal row. */
const stopEditing = (): void => {
	editedId = undefined;
	renderRows();
};
/** Reads the inputs of the edited row. */
const getUserFromForm = (): NewUser => {
	const data = new FormData(form);

	return readUser(data, splitSkills(String(data.get("skills"))));
};
/** Saves the edited row. */
const saveRow = async (): Promise<void> => {
	if (!editedId) return;

	const user = getUserFromForm();
	await userStore.update(editedId, user);
	onChange();
	showMessage(`${user.name} was saved.`);
};
/** Deletes a user after asking. */
const deleteUser = async ({ id, name }: User): Promise<void> => {
	if (!confirm(`Delete ${name}?`)) return;

	await userStore.remove(id);
	onChange();
	showMessage(`${name} was deleted.`);
};

export function initUserTable(handler: () => void): void {
	onChange = handler;

	createHeader("ID");
	for (const { text } of USER_FIELDS) createHeader(text);
	createHeader("Actions");

	btnPrevious.addEventListener("click", () => showPage(page - 1));
	btnNext.addEventListener("click", () => showPage(page + 1));
	form.addEventListener("submit", (event: SubmitEvent) => {
		event.preventDefault();

		saveRow();
	});
	form.addEventListener("keydown", (event: KeyboardEvent) => {
		if (event.key === "Escape" && editedId) stopEditing();
	});
}
