import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { clearIconCache, findIconFile, iconDataUrlForPath, resolveAppBundle } from "../app-icons.ts";
import { HiddenEditors } from "../contract.ts";
import {
	buildLaunchCommand,
	checkPath,
	detectEditors,
	expandPath,
	launchEditor,
	resolveEditor,
	validateFolder,
} from "../open-in-os.ts";
import {
	BUILTIN_EDITOR_IDS,
	customAppDisplayName,
	customAppLabel,
	isBuiltinEditorId,
	isHiddenBuiltin,
	pickFallbackDefault,
	pickFallbackTarget,
	resolveEditorTarget,
	visibleBuiltins,
} from "../targets.ts";

function touch(file: string): void {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, "");
}

function bundle(dir: string): void {
	mkdirSync(dir, { recursive: true });
}

describe("detectEditors", () => {
	it("detects every built-in editor from app roots, bundle CLIs, home CLIs, and path dirs", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const appRoots = [join(root, "Applications"), join(root, "Applications", "AI Tools")];
			const pathDirs = [join(root, "pathbin")];

			const devinApp = join(appRoots[1]!, "Devin.app");
			const devinNextApp = join(appRoots[1]!, "Devin - Next.app");
			const vscodeApp = join(appRoots[0]!, "Visual Studio Code.app");
			const insidersApp = join(appRoots[0]!, "Visual Studio Code - Insiders.app");
			const cursorApp = join(appRoots[1]!, "Cursor.app");
			const zedApp = join(appRoots[0]!, "Zed.app");
			const antigravityApp = join(appRoots[0]!, "Antigravity.app");

			touch(join(devinApp, "Contents/Resources/app/bin/devin-desktop"));
			touch(join(devinNextApp, "Contents/Resources/app/bin/devin-desktop-next"));
			touch(join(vscodeApp, "Contents/Resources/app/bin/code"));
			touch(join(insidersApp, "Contents/Resources/app/bin/code"));
			touch(join(cursorApp, "Contents/Resources/app/bin/cursor"));
			touch(join(zedApp, "Contents/MacOS/cli"));
			bundle(antigravityApp);
			touch(join(home, ".local/bin/devin"));
			touch(join(home, ".codeium/windsurf/bin/windsurf"));

			const editors = detectEditors({ platform: "darwin", home, appRoots, pathDirs });
			assert.equal(editors.length, 8);
			const byId = new Map(editors.map((editor) => [editor.id, editor]));

			assert.deepEqual(byId.get("devin"), {
				id: "devin",
				label: "Devin Desktop",
				installed: true,
				appPath: devinApp,
				cliPath: join(devinApp, "Contents/Resources/app/bin/devin-desktop"),
			});
			assert.deepEqual(byId.get("devin-next"), {
				id: "devin-next",
				label: "Devin Desktop Next",
				installed: true,
				appPath: devinNextApp,
				cliPath: join(devinNextApp, "Contents/Resources/app/bin/devin-desktop-next"),
			});
			assert.equal(byId.get("vscode")?.appPath, vscodeApp);
			assert.equal(byId.get("vscode")?.cliPath, join(vscodeApp, "Contents/Resources/app/bin/code"));
			assert.equal(byId.get("vscode-insiders")?.appPath, insidersApp);
			assert.equal(byId.get("cursor")?.appPath, cursorApp);
			assert.equal(byId.get("zed")?.appPath, zedApp);
			assert.equal(byId.get("zed")?.cliPath, join(zedApp, "Contents/MacOS/cli"));
			assert.deepEqual(byId.get("antigravity"), {
				id: "antigravity",
				label: "Antigravity",
				installed: true,
				appPath: antigravityApp,
			});
			assert.deepEqual(byId.get("windsurf"), {
				id: "windsurf",
				label: "Windsurf",
				installed: true,
				cliPath: join(home, ".codeium/windsurf/bin/windsurf"),
			});
			for (const editor of editors) {
				assert.equal(editor.installed, true, `${editor.id} should be installed`);
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("falls back to ~/.local/bin/devin when the app bundle is absent", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const devinCli = join(home, ".local/bin/devin");
			touch(devinCli);
			const editors = detectEditors({
				platform: "darwin",
				home,
				appRoots: [join(root, "Applications")],
				pathDirs: [join(root, "pathbin")],
			});
			const devin = editors.find((editor) => editor.id === "devin");
			assert.deepEqual(devin, {
				id: "devin",
				label: "Devin Desktop",
				installed: true,
				cliPath: devinCli,
			});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("reports not detected when nothing is installed", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const editors = detectEditors({
				platform: "darwin",
				home: join(root, "home"),
				appRoots: [join(root, "Applications")],
				pathDirs: [join(root, "pathbin")],
			});
			for (const editor of editors) {
				assert.equal(editor.installed, false, `${editor.id} should not be installed`);
				assert.equal(editor.appPath, undefined);
				assert.equal(editor.cliPath, undefined);
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("ignores macOS app roots on other platforms and uses path dirs", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const appRoots = [join(root, "Applications")];
			bundle(join(appRoots[0]!, "Visual Studio Code.app"));
			const binDir = join(root, "bin");
			const codeBin = join(binDir, "code");
			touch(codeBin);
			const editors = detectEditors({
				platform: "linux",
				home: join(root, "home"),
				appRoots,
				pathDirs: [binDir],
			});
			const vscode = editors.find((editor) => editor.id === "vscode");
			assert.deepEqual(vscode, {
				id: "vscode",
				label: "VS Code",
				installed: true,
				cliPath: codeBin,
			});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("buildLaunchCommand", () => {
	it("prefers the CLI launcher and passes the folder as one argument", () => {
		const launch = buildLaunchCommand({
			editor: "devin",
			label: "Devin Desktop",
			folder: "/Users/brandon/code/my app",
			appPath: "/Applications/AI Tools/Devin.app",
			cliPath: "/Applications/AI Tools/Devin.app/Contents/Resources/app/bin/devin-desktop",
			platform: "darwin",
		});
		assert.deepEqual(launch, {
			command: "/Applications/AI Tools/Devin.app/Contents/Resources/app/bin/devin-desktop",
			args: ["/Users/brandon/code/my app"],
		});
	});

	it("uses open -a on macOS when only the app bundle is known", () => {
		const launch = buildLaunchCommand({
			editor: "antigravity",
			label: "Antigravity",
			folder: "/Users/brandon/code/repo",
			appPath: "/Applications/Antigravity.app",
			platform: "darwin",
		});
		assert.deepEqual(launch, {
			command: "open",
			args: ["-a", "/Applications/Antigravity.app", "/Users/brandon/code/repo"],
		});
	});

	it("uses cmd /c start on Windows and the binary on Linux", () => {
		assert.deepEqual(
			buildLaunchCommand({
				editor: "custom",
				label: "Custom Editor",
				folder: "C:\\code\\repo",
				appPath: "C:\\Apps\\Editor.exe",
				platform: "win32",
			}),
			{ command: "cmd", args: ["/c", "start", "", "C:\\Apps\\Editor.exe", "C:\\code\\repo"] },
		);
		assert.deepEqual(
			buildLaunchCommand({
				editor: "vscode",
				label: "VS Code",
				folder: "/home/ann/code/repo",
				cliPath: "/usr/bin/code",
				platform: "linux",
			}),
			{ command: "/usr/bin/code", args: ["/home/ann/code/repo"] },
		);
	});

	it("refuses to build a command when neither app nor CLI is known", () => {
		assert.throws(
			() => buildLaunchCommand({ editor: "zed", label: "Zed", folder: "/tmp", platform: "darwin" }),
			/Zed is not installed/,
		);
	});
});

describe("validateFolder and expandPath", () => {
	it("expands a leading tilde and trims whitespace", () => {
		assert.equal(expandPath("~", "/Users/test"), "/Users/test");
		assert.equal(expandPath("~/code/app", "/Users/test"), "/Users/test/code/app");
		assert.equal(expandPath("  /abs/path  ", "/Users/test"), "/abs/path");
		assert.equal(expandPath("", "/Users/test"), "");
	});

	it("accepts existing directories and rejects missing paths and files", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const dir = join(home, "code", "app");
			bundle(dir);
			const file = join(home, "file.txt");
			touch(file);

			assert.equal(validateFolder("~/code/app", home), dir);
			assert.equal(validateFolder(dir, home), dir);
			assert.throws(() => validateFolder(join(home, "missing"), home), /Folder does not exist/);
			assert.throws(() => validateFolder("~/file.txt", home), /Path is not a folder/);
			assert.throws(() => validateFolder("   ", home), /No folder was given/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("resolveEditor", () => {
	it("resolves custom .app bundles and binaries, expanding ~", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const app = join(home, "Applications", "My Editor.app");
			bundle(app);
			const bin = join(home, "bin", "my-editor");
			touch(bin);

			assert.deepEqual(
				resolveEditor("custom", { platform: "darwin", home, customExecutable: "~/Applications/My Editor.app" }),
				{ id: "custom", label: "My Editor", installed: true, appPath: app },
			);
			assert.deepEqual(resolveEditor("custom", { platform: "darwin", home, customExecutable: "~/bin/my-editor" }), {
				id: "custom",
				label: "my-editor",
				installed: true,
				cliPath: bin,
			});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("derives custom labels from the path basename and points errors at preferences", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const app = join(home, "Applications", "OpenCode.app");
			bundle(app);
			const resolved = resolveEditor("custom", {
				platform: "darwin",
				home,
				customExecutable: "~/Applications/OpenCode.app",
			});
			assert.equal(resolved.label, "OpenCode");
			assert.throws(
				() => resolveEditor("custom", { platform: "darwin", home, customExecutable: "~/Applications/Gone.app" }),
				/Your preferences → Open In/,
			);
			assert.throws(
				() => resolveEditor("custom", { platform: "darwin", home, customExecutable: "" }),
				/Your preferences → Open In/,
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("reports helpful errors for missing custom paths and uninstalled editors", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const options = {
				platform: "darwin" as const,
				home: join(root, "home"),
				appRoots: [join(root, "Applications")],
				pathDirs: [join(root, "pathbin")],
			};
			assert.throws(
				() => resolveEditor("custom", { ...options, customExecutable: "  " }),
				/Custom executable path is empty/,
			);
			assert.throws(
				() => resolveEditor("custom", { ...options, customExecutable: "~/nope.app" }),
				/Custom executable not found/,
			);
			assert.throws(() => resolveEditor("cursor", options), /Cursor is not installed/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("checkPath", () => {
	it("reports app bundles, binaries, and missing paths", () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const app = join(home, "Applications", "OpenCode.app");
			bundle(app);
			const bin = join(home, "bin", "my-editor");
			touch(bin);
			const plainDir = join(home, "code");
			bundle(plainDir);

			assert.deepEqual(checkPath("~/Applications/OpenCode.app", home), {
				exists: true,
				isDirectory: true,
				kind: "app",
			});
			assert.deepEqual(checkPath("~/bin/my-editor", home), {
				exists: true,
				isDirectory: false,
				kind: "binary",
			});
			assert.deepEqual(checkPath("~/Applications/Gone.app", home), {
				exists: false,
				isDirectory: false,
				kind: "missing",
			});
			assert.deepEqual(checkPath("", home), { exists: false, isDirectory: false, kind: "missing" });
			assert.deepEqual(checkPath("~/code", home), { exists: true, isDirectory: true, kind: "missing" });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("editor target helpers", () => {
	it("derives custom app labels and display names", () => {
		assert.equal(customAppLabel("/Applications/AI Tools/OpenCode.app"), "OpenCode");
		assert.equal(customAppLabel("/Applications/My Editor.app/"), "My Editor");
		assert.equal(customAppLabel("~/bin/my-editor"), "my-editor");
		assert.equal(customAppLabel("C:\\\\Apps\\\\Editor.app"), "Editor");
		assert.equal(customAppLabel("   "), "Custom Editor");
		assert.equal(customAppDisplayName({ name: "  Work IDE ", path: "/Applications/OpenCode.app" }), "Work IDE");
		assert.equal(customAppDisplayName({ name: "", path: "/Applications/OpenCode.app" }), "OpenCode");
	});

	it("resolves DefaultEditor values to launch targets", () => {
		const apps = [
			{ name: "", path: "/Applications/OpenCode.app" },
			{ name: "Other", path: "/Applications/Other.app" },
		];
		assert.equal(BUILTIN_EDITOR_IDS.length, 8);
		assert.equal(isBuiltinEditorId("cursor"), true);
		assert.equal(isBuiltinEditorId("custom"), false);
		assert.deepEqual(resolveEditorTarget("devin", apps), { editor: "devin" });
		assert.deepEqual(resolveEditorTarget("vscode-insiders", apps), { editor: "vscode-insiders" });
		assert.deepEqual(resolveEditorTarget("/Applications/OpenCode.app", apps), {
			editor: "custom",
			customExecutable: "/Applications/OpenCode.app",
		});
		assert.deepEqual(resolveEditorTarget("custom:/Applications/Other.app", apps), {
			editor: "custom",
			customExecutable: "/Applications/Other.app",
		});
		assert.deepEqual(resolveEditorTarget("custom", apps), {
			editor: "custom",
			customExecutable: "/Applications/OpenCode.app",
		});
		assert.deepEqual(resolveEditorTarget("custom", []), { editor: "devin" });
		assert.deepEqual(resolveEditorTarget("", apps), { editor: "devin" });
		assert.deepEqual(resolveEditorTarget("/Applications/Removed.app", apps), {
			editor: "custom",
			customExecutable: "/Applications/Removed.app",
		});
	});

	it("filters hidden built-ins and picks fallback defaults", () => {
		const apps = [{ name: "", path: "/Applications/OpenCode.app" }];
		assert.deepEqual(visibleBuiltins([]), [...BUILTIN_EDITOR_IDS]);
		assert.deepEqual(
			visibleBuiltins(["devin", "zed"]),
			BUILTIN_EDITOR_IDS.filter((id) => id !== "devin" && id !== "zed"),
		);
		assert.equal(isHiddenBuiltin("devin", ["devin"]), true);
		assert.equal(isHiddenBuiltin("vscode", ["devin"]), false);
		assert.equal(isHiddenBuiltin("/Applications/OpenCode.app", ["devin"]), false);

		assert.equal(pickFallbackDefault([], apps), "devin");
		assert.equal(pickFallbackDefault(["devin"], apps), "devin-next");
		assert.equal(
			pickFallbackDefault(["devin"], apps, (id) => id === "cursor"),
			"cursor",
		);
		assert.equal(
			pickFallbackDefault(["devin"], apps, () => false),
			"/Applications/OpenCode.app",
		);
		assert.equal(
			pickFallbackDefault(["devin"], [], () => false),
			"devin",
		);
		assert.deepEqual(
			pickFallbackTarget(["devin"], apps, (id) => id === "zed"),
			{ editor: "zed" },
		);

		assert.deepEqual(resolveEditorTarget("devin", apps, ["devin"]), { editor: "devin-next" });
		assert.deepEqual(resolveEditorTarget("cursor", apps, ["devin"]), { editor: "cursor" });
		assert.deepEqual(resolveEditorTarget("devin", apps, BUILTIN_EDITOR_IDS), {
			editor: "custom",
			customExecutable: "/Applications/OpenCode.app",
		});
	});

	it("validates the HiddenEditors preference schema", () => {
		assert.equal(checkValue(HiddenEditors.schema, []), undefined);
		assert.equal(checkValue(HiddenEditors.schema, ["devin", "cursor"]), undefined);
		assert.notEqual(checkValue(HiddenEditors.schema, ["nope"]), undefined);
		assert.notEqual(checkValue(HiddenEditors.schema, "devin"), undefined);
	});
});

describe("app icons", () => {
	it("resolves .app bundles from literal paths, including nested binaries", () => {
		const bundle = "/Applications/AI Tools/OpenCode.app";
		const bin = `${bundle}/Contents/Resources/app/bin/opencode`;
		const existing = new Set([bundle, bin]);
		const exists = (path: string) => existing.has(path);

		assert.equal(resolveAppBundle(bundle, { exists }), bundle);
		assert.equal(resolveAppBundle(`${bundle}/`, { exists }), bundle);
		assert.equal(resolveAppBundle(bin, { exists }), bundle);
		assert.equal(resolveAppBundle("/Applications/Missing.app", { exists }), undefined);
		assert.equal(resolveAppBundle("/Users/ann/.codeium/windsurf/bin/windsurf", { exists }), undefined);
		assert.equal(resolveAppBundle("", { exists }), undefined);
	});

	it("finds icon files from Info.plist keys or the first .icns in Resources", async () => {
		const app = "/Applications/OpenCode.app";
		const resources = `${app}/Contents/Resources`;

		const byFile = await findIconFile(app, {
			exists: (path) => path === `${resources}/AppIcon.icns`,
			readPlist: async () => JSON.stringify({ CFBundleIconFile: "AppIcon" }),
		});
		assert.equal(byFile, `${resources}/AppIcon.icns`);

		const byFileWithExt = await findIconFile(app, {
			exists: (path) => path === `${resources}/Icon.icns`,
			readPlist: async () => JSON.stringify({ CFBundleIconFile: "Icon.icns" }),
		});
		assert.equal(byFileWithExt, `${resources}/Icon.icns`);

		const byName = await findIconFile(app, {
			exists: (path) => path === `${resources}/Named.icns`,
			readPlist: async () => JSON.stringify({ CFBundleIconName: "Named" }),
		});
		assert.equal(byName, `${resources}/Named.icns`);

		const fallback = await findIconFile(app, {
			exists: (path) => path === `${resources}/a.icns` || path === `${resources}/z.icns`,
			readDir: () => ["z.icns", "readme.txt", "a.icns"],
			readPlist: async () => {
				throw new Error("plutil failed");
			},
		});
		assert.equal(fallback, `${resources}/a.icns`);

		const none = await findIconFile(app, {
			exists: () => false,
			readDir: () => [],
			readPlist: async () => undefined,
		});
		assert.equal(none, undefined);
	});

	it("extracts, caches, and converts icns icons without touching real apps", async () => {
		clearIconCache();
		const bundle = "/Applications/OpenCode.app";
		const resources = `${bundle}/Contents/Resources`;
		const icns = `${resources}/AppIcon.icns`;
		let mtime = 100;
		let conversions = 0;
		const png = Buffer.from("png-bytes");
		const options = {
			platform: "darwin" as const,
			exists: (path: string) => path === bundle || path === icns,
			readPlist: async () => JSON.stringify({ CFBundleIconFile: "AppIcon" }),
			statMtimeMs: () => mtime,
			convertIcns: async () => {
				conversions += 1;
				return png;
			},
		};
		const expected = `data:image/png;base64,${png.toString("base64")}`;

		assert.equal(await iconDataUrlForPath(`${bundle}/Contents/Resources/app/bin/opencode`, options), expected);
		assert.equal(conversions, 1);
		assert.equal(await iconDataUrlForPath(bundle, options), expected);
		assert.equal(conversions, 1);

		mtime = 200;
		assert.equal(await iconDataUrlForPath(bundle, options), expected);
		assert.equal(conversions, 2);

		clearIconCache();
		let failingConversions = 0;
		const failing = {
			...options,
			convertIcns: async () => {
				failingConversions += 1;
				return undefined;
			},
		};
		assert.equal(await iconDataUrlForPath(bundle, failing), undefined);
		assert.equal(await iconDataUrlForPath(bundle, failing), undefined);
		assert.equal(failingConversions, 1);
	});

	it("reads png icons directly and returns nothing off macOS or without a bundle", async () => {
		clearIconCache();
		const bundle = "/Applications/OpenCode.app";
		const png = `${bundle}/Contents/Resources/icon.png`;
		const bytes = Buffer.from("png");
		let conversions = 0;
		const options = {
			platform: "darwin" as const,
			exists: (path: string) => path === bundle || path === png,
			readPlist: async () => JSON.stringify({ CFBundleIconFile: "icon.png" }),
			statMtimeMs: () => 1,
			readFile: () => bytes,
			convertIcns: async () => {
				conversions += 1;
				return undefined;
			},
		};
		assert.equal(await iconDataUrlForPath(bundle, options), `data:image/png;base64,${bytes.toString("base64")}`);
		assert.equal(conversions, 0);

		assert.equal(await iconDataUrlForPath(bundle, { ...options, platform: "linux" }), undefined);
		assert.equal(await iconDataUrlForPath("/Users/ann/bin/editor", options), undefined);
	});
});

describe("launchEditor", () => {
	it("launches each detected editor through the injected runner without touching real apps", async () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			const home = join(root, "home");
			const folder = join(home, "code", "my app");
			bundle(folder);
			const appRoots = [join(root, "Applications"), join(root, "Applications", "AI Tools")];
			const pathDirs = [join(root, "pathbin")];

			const apps: Record<string, string> = {
				"Devin.app": join(appRoots[1]!, "Devin.app"),
				"Devin - Next.app": join(appRoots[1]!, "Devin - Next.app"),
				"Visual Studio Code.app": join(appRoots[0]!, "Visual Studio Code.app"),
				"Visual Studio Code - Insiders.app": join(appRoots[0]!, "Visual Studio Code - Insiders.app"),
				"Cursor.app": join(appRoots[1]!, "Cursor.app"),
				"Zed.app": join(appRoots[0]!, "Zed.app"),
			};
			touch(join(apps["Devin.app"]!, "Contents/Resources/app/bin/devin-desktop"));
			touch(join(apps["Devin - Next.app"]!, "Contents/Resources/app/bin/devin-desktop-next"));
			touch(join(apps["Visual Studio Code.app"]!, "Contents/Resources/app/bin/code"));
			touch(join(apps["Visual Studio Code - Insiders.app"]!, "Contents/Resources/app/bin/code"));
			touch(join(apps["Cursor.app"]!, "Contents/Resources/app/bin/cursor"));
			touch(join(apps["Zed.app"]!, "Contents/MacOS/cli"));
			const antigravityApp = join(appRoots[0]!, "Antigravity.app");
			bundle(antigravityApp);
			const windsurfCli = join(home, ".codeium/windsurf/bin/windsurf");
			touch(windsurfCli);

			const calls: { command: string; args: readonly string[] }[] = [];
			const run = async (command: string, args: readonly string[]) => {
				calls.push({ command, args });
			};
			const options = { platform: "darwin" as const, home, appRoots, pathDirs, run };

			const expected: Record<string, { command: string; args: string[] }> = {
				devin: { command: join(apps["Devin.app"]!, "Contents/Resources/app/bin/devin-desktop"), args: [folder] },
				"devin-next": {
					command: join(apps["Devin - Next.app"]!, "Contents/Resources/app/bin/devin-desktop-next"),
					args: [folder],
				},
				vscode: {
					command: join(apps["Visual Studio Code.app"]!, "Contents/Resources/app/bin/code"),
					args: [folder],
				},
				"vscode-insiders": {
					command: join(apps["Visual Studio Code - Insiders.app"]!, "Contents/Resources/app/bin/code"),
					args: [folder],
				},
				cursor: { command: join(apps["Cursor.app"]!, "Contents/Resources/app/bin/cursor"), args: [folder] },
				zed: { command: join(apps["Zed.app"]!, "Contents/MacOS/cli"), args: [folder] },
				antigravity: { command: "open", args: ["-a", antigravityApp, folder] },
				windsurf: { command: windsurfCli, args: [folder] },
			};

			for (const [editor, want] of Object.entries(expected)) {
				calls.length = 0;
				const result = await launchEditor({
					...options,
					editor: editor as Parameters<typeof launchEditor>[0]["editor"],
					folder: "~/code/my app",
				});
				assert.deepEqual(calls, [want], `${editor} launch command`);
				assert.equal(result.folder, folder);
				assert.equal(result.editor, editor);
			}

			calls.length = 0;
			const customApp = join(home, "Applications", "My Editor.app");
			bundle(customApp);
			const customResult = await launchEditor({
				...options,
				editor: "custom",
				customExecutable: "~/Applications/My Editor.app",
				folder,
			});
			assert.deepEqual(calls, [{ command: "open", args: ["-a", customApp, folder] }]);
			assert.equal(customResult.appPath, customApp);
			assert.equal(customResult.label, "My Editor");

			calls.length = 0;
			const customBin = join(home, "bin", "my-editor");
			touch(customBin);
			const binResult = await launchEditor({
				...options,
				editor: "custom",
				customExecutable: "~/bin/my-editor",
				folder,
			});
			assert.deepEqual(calls, [{ command: customBin, args: [folder] }]);
			assert.equal(binResult.cliPath, customBin);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("does not run anything when the folder or editor is invalid", async () => {
		const root = mkdtempSync(join(tmpdir(), "pi-roam-open-in-test-"));
		try {
			let ran = false;
			const run = async () => {
				ran = true;
			};
			const options = {
				platform: "darwin" as const,
				home: join(root, "home"),
				appRoots: [join(root, "Applications")],
				pathDirs: [join(root, "pathbin")],
				run,
			};
			const folder = join(root, "folder");
			bundle(folder);
			await assert.rejects(launchEditor({ ...options, editor: "zed", folder }), /Zed is not installed/);
			await assert.rejects(
				launchEditor({ ...options, editor: "devin", folder: join(root, "missing") }),
				/Folder does not exist/,
			);
			assert.equal(ran, false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
