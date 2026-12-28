import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
	build: {
		lib: {
			// one file per import path, see "exports" in package.json
			entry: {
				index: "src/index.ts",
				indexeddb: "src/indexedDB.ts",
				webstorage: "src/webStorage.ts",
			},
			formats: ["es"],
		},
	},
	test: {
		projects: [
			{
				test: {
					name: "browser",
					include: ["tests/*.spec.ts"],
					exclude: ["tests/server.spec.ts"],
					browser: {
						enabled: true,
						headless: true,
						screenshotFailures: false,
						// uses the installed Chrome instead of downloading a browser
						provider: playwright({ launchOptions: { channel: "chrome" } }),
						instances: [{ browser: "chromium" }],
					},
				},
			},
			{
				// no browser: server-side rendering
				test: { name: "server", include: ["tests/server.spec.ts"], environment: "node" },
			},
		],
	},
});
