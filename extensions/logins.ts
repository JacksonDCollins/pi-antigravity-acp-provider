import fs from "node:fs";
import path from "node:path";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { clearAntigravityCredentials } from "../src/acp/antigravity.js";
import { DEFAULT_LOGIN, loginRoot, providerAcpDirectory } from "../src/acp/credential-storage.js";
import { AcpSessionStore } from "../src/acp/session-store.js";
import { isGoogleLoginMarker } from "../src/auth.js";
import { loginPreferences, savedLogins, startupLogin, updateLoginPreferences } from "../src/logins.js";
import { resolveConfigRoot } from "../src/config.js";
import { PROVIDER_ID } from "../src/models.js";
import type { AntigravityRuntime } from "../src/runtime.js";

const ADD = "+ Add Google login…";
const SET_DEFAULT = "Set default login…";
const REMEMBER = "Remember last selection";
const REMOVE = "Remove login…";

async function removeLogin(ctx: ExtensionCommandContext, runtime: AntigravityRuntime, names: string[]) {
	const name = await ctx.ui.select("Remove which Google login?", names);
	if (!name || !names.includes(name)) return;
	const remaining = names.filter(item => item !== name);
	const active = runtime.loginName;
	const next = name !== active ? active : remaining.length ? startupLogin(remaining) : undefined;
	const effect = next ? `Active afterward: ${next}.` : "You will need to sign in again.";
	if (!await ctx.ui.confirm(`Remove Google login “${name}”?`,
		`Delete its local sign-in and ACP session bindings for this Pi profile. Close other Pi processes using it first. ${effect}`)) return;
	if (runtime.loginName !== active || !savedLogins().includes(name)) throw new Error("Logins changed. Reopen the picker.");
	if (next) {
		if (next !== active) await runtime.selectLogin(next);
		clearAntigravityCredentials(providerAcpDirectory(name));
		new AcpSessionStore(path.join(loginRoot(name), "sessions.json")).clear();
	} else {
		await runtime.logout();
	}
	updateLoginPreferences(prefs => {
		if (prefs.fixed === name) delete prefs.fixed;
		if (next) prefs.last = next;
		else delete prefs.last;
	});
	ctx.ui.notify(`Removed Google login: ${name}`, "info");
	return next !== active ? next : undefined;
}

export async function pickLogin(ctx: ExtensionCommandContext, runtime: AntigravityRuntime): Promise<void> {
	const { ui } = ctx;
	if (!ctx.hasUI || !ctx.isIdle()) throw new Error("Choose a login in an idle interactive Pi session.");
	const names = savedLogins();
	if (names.length && !names.includes(runtime.loginName)) await runtime.selectLogin(startupLogin(names));
	const key = await ctx.modelRegistry.getApiKeyForProvider(PROVIDER_ID).catch(() => undefined);
	if (!key || !isGoogleLoginMarker(key)) {
		ui.notify("Sign in with Google using /login antigravity-acp first.", "warning");
		return;
	}
	const root = path.join(resolveConfigRoot(), "logins");
	const { fixed } = loginPreferences();
	const labels = names.map(name => name === runtime.loginName ? `${name} (active)` : name);
	const mode = fixed && names.includes(fixed) ? `default: ${fixed}` : "remember last selection";
	const choice = await ui.select(`Antigravity Google login — ${mode}`, [...labels, ADD, SET_DEFAULT, REMOVE]);
	if (!choice) return;
	if (choice === SET_DEFAULT) {
		const selected = await ui.select("Start new Pi processes with", [...names, REMEMBER]);
		if (!selected) return;
		updateLoginPreferences(prefs => {
			if (selected === REMEMBER) delete prefs.fixed;
			else prefs.fixed = selected;
			prefs.last = runtime.loginName;
		});
		ui.notify(`Startup login: ${selected}`, "info");
		return;
	}
	let name: string | undefined = choice === REMOVE
		? await removeLogin(ctx, runtime, names)
		: names[labels.indexOf(choice)];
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
	if (!name) return;
	if (choice !== REMOVE) {
		await runtime.selectLogin(name);
		const selected = name;
		updateLoginPreferences(prefs => { prefs.last = selected; });
	}
	ui.notify(`Antigravity Google login: ${name}`, "info");
	await ctx.modelRegistry.refresh?.({ allowNetwork: true, providers: [PROVIDER_ID], force: true, signal: AbortSignal.timeout(30_000) })
		.catch(() => ui.notify("Could not refresh Antigravity models.", "warning"));
}
