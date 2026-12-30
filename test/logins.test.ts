import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { pickLogin } from "../extensions/logins.js";
import { AntigravityAcpConnection } from "../src/acp/connection.js";
import { loginRoot } from "../src/acp/credential-storage.js";
import { hasSavedGoogleLogin, newGoogleLoginMarker } from "../src/auth.js";
import { AntigravityRuntime } from "../src/runtime.js";

it("adds and switches saved logins without overwriting the original login or sessions", async () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "acp-picker-"));
	vi.stubEnv("PI_CODING_AGENT_DIR", root);
	vi.stubEnv("PI_ANTIGRAVITY_ACP_OAUTH_MODE", "browser");
	const agent = fileURLToPath(new URL("./fixtures/fake-agent.mjs", import.meta.url));
	let scenario = "browser-auth";
	const runtime = new AntigravityRuntime(options => new AntigravityAcpConnection({
		...options, command: process.execPath, args: [agent, scenario],
	}));
	const select = vi.fn();
	const pick = (choice?: string, input = "work") => {
		select.mockResolvedValueOnce(choice);
		return pickLogin({
			hasUI: true, isIdle: () => true,
			modelRegistry: { getApiKeyForProvider: async () => newGoogleLoginMarker() },
			ui: { select, input: async () => input, notify: vi.fn() },
		} as unknown as ExtensionCommandContext, runtime);
	};
	try {
		await runtime.loginGoogle();
		const sessions = path.join(loginRoot("default"), "sessions.json");
		fs.writeFileSync(sessions, "[]");
		await pick();
		const add = "+ Add Google login…";
		expect(select.mock.calls[0]?.[1]).toEqual(["default (active)", add]);
		await expect(pick(add, "../bad")).rejects.toThrow("Use 1");
		await expect(pick(add, "default")).rejects.toThrow("already in use");
		scenario = "no-token";
		await expect(pick(add)).rejects.toThrow("did not save");
		expect(fs.existsSync(loginRoot("work"))).toBe(false);
		expect(runtime.loginName).toBe("default");
		scenario = "browser-auth";
		await pick(add);
		expect(runtime.loginName).toBe("work");
		expect(hasSavedGoogleLogin("work")).toBe(true);
		await pick("default");
		expect(runtime.loginName).toBe("default");
		await expect(pick(add)).rejects.toThrow("already in use");
		await pick("work");
		await runtime.logout();
		expect(hasSavedGoogleLogin("work")).toBe(false);
		expect(hasSavedGoogleLogin("default")).toBe(true);
		expect(fs.readFileSync(sessions, "utf8")).toBe("[]");
	} finally {
		await runtime.close();
		vi.unstubAllEnvs();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
