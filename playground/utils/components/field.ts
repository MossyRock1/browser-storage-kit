import { createInput } from "./input";

/** Creates a form field: a label with its input below. */
export const createField = (text: string, props: Partial<HTMLInputElement>): HTMLLabelElement => {
	return createInput(text, "field", { ...props, className: "input" }).label;
};
