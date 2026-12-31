/** Creates an input inside its label. */
export const createInput = (text: string, className: string, props: Partial<HTMLInputElement>) => {
	const label = document.createElement("label");
	const input = document.createElement("input");

	label.className = className;
	Object.assign(input, props);
	label.append(text, input);

	return { label, input };
};
