/** A user in the database, which also sets the id. */
export interface User {
	id: number;
	name: string;
	city: string;
	age: number;
	email: string;
	skills: string[];
}
/** User without an id, everything that can be typed in. */
export type NewUser = Omit<User, "id">;

/** Describes how a field is shown and typed in. */
interface UserField {
	text: string;
	name: keyof NewUser;
	type: string;
	placeholder?: string;
}

/** All fields that can be typed in, used by the creation, the search and the table. */
export const USER_FIELDS: UserField[] = [
	{ text: "Name", name: "name", type: "text" },
	{ text: "City", name: "city", type: "text" },
	{ text: "Age", name: "age", type: "number" },
	{ text: "Email", name: "email", type: "email" },
	{ text: "Skills", name: "skills", type: "text", placeholder: "Vue, CSS" },
];

/** Splits typed skills by comma: "Vue, Machine Learning" => ["Vue", "Machine Learning"] */
export const splitSkills = (text: string): string[] => {
	return text
		.split(",")
		.map((skill) => skill.trim())
		.filter(Boolean);
};
/** Reads a user from a form, every form has its own way to enter skills. */
export const readUser = (data: FormData, skills: string[]): NewUser => ({
	name: String(data.get("name")),
	city: String(data.get("city")),
	age: parseFloat(String(data.get("age"))), // empty: NaN => null
	email: String(data.get("email")),
	skills,
});
