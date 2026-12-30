import fs from "node:fs";
import path from "node:path";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { DEFAULT_LOGIN, LOGIN_NAME, loginRoot } from "../src/acp/credential-storage.js";
import { hasSavedGoogleLogin, isGoogleLoginMarker } from "../src/auth.js";
import { resolveConfigRoot } from "../src/config.js";
import { PROVIDER_ID } from "../src/models.js";
import type { AntigravityRuntime } from "../src/runtime.js";

const ADD = "+ Add Google login…";

export async function pickLogin(ctx: ExtensionCommandContext, runtime: AntigravityRuntime): Promise<void> {
	const { ui } = ctx;
	if (!ctx.hasUI || !ctx.isIdle()) throw new Error("Choose a login in an idle interactive Pi session.");
	const key = await ctx.modelRegistry.getApiKeyForProvider(PROVIDER_ID).catch(() => undefined);
	if (!key || !isGoogleLoginMarker(key)) {
		ui.notify("Sign in with Google using /login antigravity-acp first.", "warning");
		return;
	}
	const root = path.join(resolveConfigRoot(), "logins");
	const entries = fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : [];
	const saved = entries
		.filter(entry => entry.isDirectory() && entry.name !== DEFAULT_LOGIN && LOGIN_NAME.test(entry.name))
		.map(entry => entry.name).sort();
	const names = [DEFAULT_LOGIN, ...saved].filter(hasSavedGoogleLogin);
	const labels = names.map(name => name === runtime.loginName ? `${name} (active)` : name);
	const choice = await ui.select("Antigravity Google login — this Pi process", [...labels, ADD]);
	if (!choice) return;
	let name: string | undefined = names[labels.indexOf(choice)];
	if (choice === ADD) {
		name = (await ui.input("Name this Google login", "work"))?.trim().toLowerCase();
		if (!name) return;
		const directory = loginRoot(name);
		fs.mkdirSync(root, { recursive: true, mode: 0o700 });
		if (name === DEFAULT_LOGIN || fs.existsSync(directory)) throw new Error("That login name is already in use.");
		fs.mkdirSync(directory, { mode: 0o700 });
		try {
			ui.notify(`Signing in to Google for ${name}…`, "info");
			await runtime.loginGoogle(undefined, message => ui.notify(message, "info"), {
				showAuthorizationUrl: (url, instructions) => ui.notify(`${instructions}\n${url}`, "info"),
				async promptForCallback(signal) {
					const reply = await ui.input("Paste the final localhost callback URL", undefined, { signal });
					if (!reply) throw new Error("Sign-in cancelled.");
					return reply;
				},
			}, name);
		} catch (error) {
			fs.rmSync(directory, { recursive: true, force: true });
			throw error;
		}
	}
	if (!name || name === runtime.loginName) return;
	await runtime.selectLogin(name);
	ui.notify(`Antigravity Google login: ${name}`, "info");
	await ctx.modelRegistry.refresh?.({ allowNetwork: true, providers: [PROVIDER_ID], force: true, signal: AbortSignal.timeout(30_000) })
		.catch(() => ui.notify("Could not refresh Antigravity models.", "warning"));
}
