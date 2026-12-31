import { IndexedDBStorage } from "../../src";
import type { User } from "./user";

export const db = IndexedDBStorage.create<{ users: User }>({
	name: "playground",
	stores: {
		users: {
			keyPath: "id",
			autoIncrement: true,
			indexes: ["age"],
			unique: ["email"],
		},
	},
});

export const userStore = db.store("users");
