import { UniqueError } from "../../src";

const txtMessage = document.querySelector<HTMLParagraphElement>("[data-feature='message']")!;

/** Shows a message, replaces the one shown before. */
export const showMessage = (text: string, type: "success" | "error" = "success"): void => {
	txtMessage.textContent = text;
	txtMessage.classList.toggle("text-danger", type === "error");
};

/** Turns an error into a text for the user. */
const getErrorText = (error: unknown): string => {
	if (error instanceof UniqueError) return `This ${error.field} is already taken.`;
	if (error instanceof Error && (error.cause as Error)?.name === "ConstraintError") {
		return "The database can't be opened. Two users have the same email.";
	}

	return String(error);
};

export function initMessage(): void {
	// every error of an async function that nobody catches ends up here
	window.addEventListener("unhandledrejection", ({ reason }: PromiseRejectionEvent) => {
		showMessage(getErrorText(reason), "error");
	});
}
