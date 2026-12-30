import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DEFAULT_LOGIN, LOGIN_NAME } from "./acp/credential-storage.js";
import { withStoreLock } from "./acp/store-lock.js";
import { hasSavedGoogleLogin } from "./auth.js";
import { resolveConfigRoot } from "./config.js";

export function savedLogins(): string[] {
	const root = path.join(resolveConfigRoot(), "logins");
	const entries = fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : [];
	const saved = entries
		.filter(entry => entry.isDirectory() && entry.name !== DEFAULT_LOGIN && LOGIN_NAME.test(entry.name))
		.map(entry => entry.name).sort();
	return [DEFAULT_LOGIN, ...saved].filter(hasSavedGoogleLogin);
}

interface Preferences {
	fixed?: string;
	last?: string;
}

function preferenceFile(): string {
	return path.join(resolveConfigRoot(), "login-choice.json");
}

export function loginPreferences(): Preferences {
	try {
		const { fixed, last } = JSON.parse(fs.readFileSync(preferenceFile(), "utf8")) ?? {};
		return {
			...(typeof fixed === "string" && LOGIN_NAME.test(fixed) ? { fixed } : {}),
			...(typeof last === "string" && LOGIN_NAME.test(last) ? { last } : {}),
		};
	} catch (error) {
		if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
}

export function startupLogin(names = savedLogins()): string {
	const { fixed, last } = loginPreferences();
	if (fixed && names.includes(fixed)) return fixed;
	if (last && names.includes(last)) return last;
	return names[0] ?? DEFAULT_LOGIN;
}

export function updateLoginPreferences(update: (preferences: Preferences) => void): void {
	const file = preferenceFile();
	withStoreLock(file, () => {
		const preferences = loginPreferences();
		update(preferences);
		const temporary = `${file}.${randomUUID()}.tmp`;
		fs.writeFileSync(temporary, JSON.stringify(preferences), { mode: 0o600, flag: "wx" });
		fs.renameSync(temporary, file);
	});
}
