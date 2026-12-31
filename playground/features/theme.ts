import { WebStorage } from "../../src";
import { STORAGE_KEYS } from "../utils/constants";

const root = document.documentElement;
const btnToggle = document.querySelector<HTMLButtonElement>("[data-feature='theme']")!;

/** Toggles if the `.dark` class is active on the document. */
const toggle = (force?: boolean): boolean => root.classList.toggle("dark", force);

export function initTheme(): void {
	const isDark = WebStorage.local.get<boolean>(STORAGE_KEYS.isDark) ?? matchMedia("(prefers-color-scheme: dark)").matches;

	toggle(isDark);

	btnToggle.addEventListener("click", () => {
		WebStorage.local.set(STORAGE_KEYS.isDark, toggle());
	});
}
