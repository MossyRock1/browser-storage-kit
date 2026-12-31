/** Creates a button that only shows an icon, `title` says what it does. */
export const createIconButton = (icon: string, props: Partial<HTMLButtonElement>): HTMLButtonElement => {
	const button = document.createElement("button");
	const image = document.createElement("i");

	image.className = `fa-solid ${icon}`;
	image.ariaHidden = "true";
	button.type = "button"; // doesn't submit a form
	button.append(image);

	return Object.assign(button, props);
};
