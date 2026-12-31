import { WebStorage } from "../../src";
import { createField } from "../utils/components/field";
import { createIconButton } from "../utils/components/buttonIcon";
import { createInput } from "../utils/components/input";
import { DEFAULT_SKILLS, STORAGE_KEYS } from "../utils/constants";
import { userStore } from "../utils/db";
import { readUser, USER_FIELDS, type NewUser } from "../utils/user";
import { showMessage } from "./message";
import { runSearch } from "./userSearch";

const form = document.querySelector<HTMLFormElement>("[data-feature='user-creation']")!;

// FIELDS
const ctnFields = form.querySelector<HTMLDivElement>("[data-feature='fields']")!;

const fields = USER_FIELDS.filter(({ name }) => name !== "skills"); // skills are chosen by chips

// SKILLS
const ctnSkills = form.querySelector<HTMLDivElement>("[data-feature='skills']")!;
const ctnCustomSkill = ctnSkills.querySelector<HTMLDivElement>("[data-feature='custom']")!;
const btnAddSkill = ctnSkills.querySelector<HTMLButtonElement>("[data-ref='btn-add']")!;
const iptCustomSkill = ctnCustomSkill.querySelector<HTMLInputElement>("[data-ref='ipt']")!;
const btnConfirmSkill = ctnCustomSkill.querySelector<HTMLButtonElement>("[data-ref='btn-confirm']")!;

const iptChips = new Map<string, HTMLInputElement>(); // <skill, checkbox>

/** Custom skills from earlier visits. */
const getCustomSkills = (): string[] => {
	return WebStorage.local.get<string[]>(STORAGE_KEYS.customSkills) ?? [];
};
/** Remembers a new custom skill. */
const saveCustomSkill = (skill: string): void => {
	WebStorage.local.set(STORAGE_KEYS.customSkills, [...getCustomSkills(), skill]);
};
/** Removes a custom skill and its chip. */
const removeCustomSkill = (skill: string, chip: HTMLElement): void => {
	const others = getCustomSkills().filter((s) => s !== skill);

	WebStorage.local.set(STORAGE_KEYS.customSkills, others);
	iptChips.delete(skill.toLowerCase());
	chip.remove();
	btnAddSkill.focus();
	saveUser(); // the skill could have been checked
};
/** Puts a remove button on a custom skill chip. */
const createRemovableChip = (skill: string, label: HTMLLabelElement): HTMLElement => {
	const chip = document.createElement("div");
	const btnRemove = createIconButton("fa-xmark", {
		title: `remove ${skill}`,
		className: "absolute inset-y-0 right-1 w-6 peer-has-checked:text-on-brand",
		onclick: () => removeCustomSkill(skill, chip),
	});

	chip.className = "relative flex";
	label.classList.add("peer", "pr-8");
	chip.append(label, btnRemove);

	return chip;
};
/** Creates a new skill chip element, only custom ones can be removed. */
const createChip = (skill: string): HTMLInputElement => {
	const { label, input } = createInput(skill, "chip", { type: "checkbox", name: "skill", value: skill, className: "sr-only" });

	btnAddSkill.before(DEFAULT_SKILLS.includes(skill) ? label : createRemovableChip(skill, label));
	iptChips.set(skill.toLowerCase(), input);

	return input;
};
/** Shows the text field instead of the '+' button. */
const showSkillInput = (): void => {
	btnAddSkill.hidden = true;
	ctnCustomSkill.hidden = false;
	iptCustomSkill.focus();
};
/** Clears the text field and shows the '+' button again. */
const hideSkillInput = (): void => {
	btnAddSkill.hidden = false;
	ctnCustomSkill.hidden = true;
	iptCustomSkill.value = "";
	btnAddSkill.focus();
};
/** Checks the typed skill, a new one is created and saved first. */
const confirmSkill = (): void => {
	const skill = iptCustomSkill.value.trim();
	hideSkillInput();
	if (!skill) return;

	let iptChip = iptChips.get(skill.toLowerCase());
	if (!iptChip) {
		iptChip = createChip(skill);
		saveCustomSkill(skill);
	}

	iptChip.checked = true;
	saveUser(); // checking by code fires no input event
};
/** All skill options: default and custom. */
const getSkills = (): string[] => {
	return [...DEFAULT_SKILLS, ...getCustomSkills()];
};

// USER
/** Reads the form into a user. */
const getUserFromForm = (): NewUser => {
	const data = new FormData(form);

	return readUser(data, data.getAll("skill").map(String));
};
/** Remembers the typed user until it's added. */
const saveUser = (): void => {
	WebStorage.session.set(STORAGE_KEYS.newUser, getUserFromForm());
};
/** Fills the form with the remembered user. */
const restoreUser = (): void => {
	const user = WebStorage.session.get<NewUser>(STORAGE_KEYS.newUser);
	if (!user) return;

	for (const { name } of fields) {
		const iptField = ctnFields.querySelector<HTMLInputElement>(`[name='${name}']`)!;
		iptField.value = String(user[name] ?? "");
	}

	for (const skill of user.skills) {
		const iptChip = iptChips.get(skill.toLowerCase());
		if (iptChip) iptChip.checked = true;
	}
};

export function initUserCreation(): void {
	for (const { text, ...props } of fields) ctnFields.append(createField(text, { ...props, required: true }));
	for (const skill of getSkills()) createChip(skill);
	restoreUser();

	btnAddSkill.addEventListener("click", showSkillInput);
	btnConfirmSkill.addEventListener("click", confirmSkill);
	iptCustomSkill.addEventListener("keydown", (event: KeyboardEvent) => {
		if (event.key === "Escape") hideSkillInput();
		if (event.key !== "Enter") return;

		event.preventDefault();
		confirmSkill();
	});
	form.addEventListener("input", saveUser);
	form.addEventListener("submit", async (event: SubmitEvent) => {
		event.preventDefault();

		const user = getUserFromForm();
		await userStore.set(user);

		form.reset();
		WebStorage.session.remove(STORAGE_KEYS.newUser);
		runSearch(); // update the table
		showMessage(`${user.name} was added.`);
	});
}
