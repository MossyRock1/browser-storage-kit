/** Keys of everything saved in the web storage. */
export const STORAGE_KEYS = {
	isDark: "theme:is-dark",
	customSkills: "user-creation:custom-skills",
	newUser: "user-creation:user",
	searchInput: "user-search:input",
	lastSearch: "user-search:last-search",
};

/** Skills that always exist, they can't be removed. */
export const DEFAULT_SKILLS = ["HTML", "CSS", "TypeScript", "MongoDB", "C#"];

/** Order of the users if nothing was searched for yet. */
export const DEFAULT_SORT = "id";

/** Number of users on one page of the table. */
export const PAGE_SIZE = 25;

/** Number of users that "Add samples" adds. */
export const SAMPLE_COUNT = 10;
