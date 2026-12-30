// OS helpers for Open In: editor detection, folder validation, launch command construction, and launching.

import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { EditorDetection, EditorId } from "./contract.ts";
import { customAppLabel } from "./targets.ts";

const execFileAsync = promisify(execFile);

/** A built-in editor (every editor except the user-supplied custom one). */
export type BuiltinEditorId = Exclude<EditorId, "custom">;

/** How one built-in editor is found on disk. */
export interface EditorSpec {
	readonly id: BuiltinEditorId;
	readonly label: string;
	/** macOS app bundle directory names, searched in the app roots. */
	readonly appNames: readonly string[];
	/** CLI launcher paths relative to a detected `.app` bundle. */
	readonly appBinClis: readonly string[];
	/** Explicit CLI candidate paths derived from the home directory. */
	readonly cliPaths: (home: string) => readonly string[];
	/** Binary names searched in the standard path directories. */
	readonly pathBinaries: readonly string[];
}

/** The built-in editors, in the order the UI lists them. */
export const EDITOR_SPECS: readonly EditorSpec[] = [
	{
		id: "devin",
		label: "Devin Desktop",
		appNames: ["Devin.app"],
		appBinClis: ["Contents/Resources/app/bin/devin-desktop"],
		cliPaths: (home) => [join(home, ".local", "bin", "devin")],
		pathBinaries: ["devin-desktop"],
	},
	{
		id: "devin-next",
		label: "Devin Desktop Next",
		appNames: ["Devin - Next.app"],
		appBinClis: ["Contents/Resources/app/bin/devin-desktop-next"],
		cliPaths: () => [],
		pathBinaries: ["devin-desktop-next"],
	},
	{
		id: "vscode",
		label: "VS Code",
		appNames: ["Visual Studio Code.app"],
		appBinClis: ["Contents/Resources/app/bin/code"],
		cliPaths: () => [],
		pathBinaries: ["code"],
	},
	{
		id: "vscode-insiders",
		label: "VS Code Insiders",
		appNames: ["Visual Studio Code - Insiders.app"],
		appBinClis: ["Contents/Resources/app/bin/code"],
		cliPaths: () => [],
		pathBinaries: ["code-insiders"],
	},
	{
		id: "cursor",
		label: "Cursor",
		appNames: ["Cursor.app"],
		appBinClis: ["Contents/Resources/app/bin/cursor"],
		cliPaths: (home) => [join(home, ".local", "bin", "cursor")],
		pathBinaries: ["cursor"],
	},
	{
		id: "zed",
		label: "Zed",
		appNames: ["Zed.app"],
		appBinClis: ["Contents/MacOS/cli"],
		cliPaths: (home) => [join(home, ".local", "bin", "zed")],
		pathBinaries: ["zed"],
	},
	{
		id: "antigravity",
		label: "Antigravity",
		appNames: ["Antigravity.app"],
		appBinClis: [],
		cliPaths: () => [],
		pathBinaries: ["antigravity"],
	},
	{
		id: "windsurf",
		label: "Windsurf",
		appNames: ["Windsurf.app"],
		appBinClis: ["Contents/Resources/app/bin/windsurf"],
		cliPaths: (home) => [join(home, ".codeium", "windsurf", "bin", "windsurf")],
		pathBinaries: ["windsurf"],
	},
];

/** Options for detection; tests pass fake roots, a fake home, and a fake `exists`. */
export interface DetectOptions {
	readonly platform?: NodeJS.Platform;
	readonly home?: string;
	readonly appRoots?: readonly string[];
	readonly pathDirs?: readonly string[];
	readonly exists?: (path: string) => boolean;
}

/** The app roots searched on macOS. */
export function defaultAppRoots(home: string): readonly string[] {
	return [
		"/Applications",
		"/Applications/AI Tools",
		join(home, "Applications"),
		join(home, "Applications", "AI Tools"),
	];
}

/** The PATH-like directories searched for CLI launchers. */
export function defaultPathDirs(home: string): readonly string[] {
	return [
		"/opt/homebrew/bin",
		"/usr/local/bin",
		join(home, ".local", "bin"),
		join(home, ".codeium", "windsurf", "bin"),
		"/usr/bin",
	];
}

function detectOne(
	spec: EditorSpec,
	env: {
		readonly platform: NodeJS.Platform;
		readonly home: string;
		readonly appRoots: readonly string[];
		readonly pathDirs: readonly string[];
		readonly exists: (path: string) => boolean;
	},
): EditorDetection {
	let appPath: string | undefined;
	if (env.platform === "darwin") {
		for (const root of env.appRoots) {
			for (const name of spec.appNames) {
				const candidate = join(root, name);
				if (env.exists(candidate)) {
					appPath = candidate;
					break;
				}
			}
			if (appPath) break;
		}
	}

	const cliCandidates: string[] = [];
	if (appPath) {
		for (const rel of spec.appBinClis) cliCandidates.push(join(appPath, rel));
	}
	for (const candidate of spec.cliPaths(env.home)) cliCandidates.push(candidate);
	for (const dir of env.pathDirs) {
		for (const bin of spec.pathBinaries) cliCandidates.push(join(dir, bin));
	}

	let cliPath: string | undefined;
	for (const candidate of cliCandidates) {
		if (env.exists(candidate)) {
			cliPath = candidate;
			break;
		}
	}

	return {
		id: spec.id,
		label: spec.label,
		installed: Boolean(appPath || cliPath),
		...(appPath ? { appPath } : {}),
		...(cliPath ? { cliPath } : {}),
	};
}

/** Detects every built-in editor on this machine: app bundle and CLI launcher paths. */
export function detectEditors(options: DetectOptions = {}): EditorDetection[] {
	const platform = options.platform ?? process.platform;
	const home = options.home ?? homedir();
	const exists = options.exists ?? existsSync;
	const appRoots = options.appRoots ?? (platform === "darwin" ? defaultAppRoots(home) : []);
	const pathDirs = options.pathDirs ?? defaultPathDirs(home);
	const env = { platform, home, appRoots, pathDirs, exists };
	return EDITOR_SPECS.map((spec) => detectOne(spec, env));
}

/** Expands a leading `~` to the current user's home directory. */
export function expandPath(value: string, home: string = homedir()): string {
	const trimmed = value.trim();
	if (trimmed === "~") return home;
	if (trimmed.startsWith("~/")) return join(home, trimmed.slice(2));
	return trimmed;
}

/** Expands and validates a folder: it must exist and be a directory. */
export function validateFolder(folder: string, home: string = homedir()): string {
	const expanded = expandPath(folder, home);
	if (!expanded) {
		throw new Error("No folder was given.");
	}
	let info: ReturnType<typeof statSync>;
	try {
		info = statSync(expanded);
	} catch {
		throw new Error(`Folder does not exist on this device: ${expanded}`);
	}
	if (!info.isDirectory()) {
		throw new Error(`Path is not a folder: ${expanded}`);
	}
	return expanded;
}

/** Options for resolving one editor: detection options plus the custom executable path. */
export interface ResolveOptions extends DetectOptions {
	readonly customExecutable?: string;
}

/** Resolves an editor to its app path and/or CLI path, throwing when it is missing. */
export function resolveEditor(editor: EditorId, options: ResolveOptions = {}): EditorDetection {
	const platform = options.platform ?? process.platform;
	const home = options.home ?? homedir();
	const exists = options.exists ?? existsSync;

	if (editor === "custom") {
		const expanded = expandPath(options.customExecutable ?? "", home);
		if (!expanded) {
			throw new Error("Custom executable path is empty. Add one in Your preferences → Open In.");
		}
		if (!exists(expanded)) {
			throw new Error(`Custom executable not found: ${expanded}. Add it in Your preferences → Open In.`);
		}
		const label = customAppLabel(expanded);
		if (platform === "darwin" && expanded.toLowerCase().endsWith(".app")) {
			return { id: "custom", label, installed: true, appPath: expanded };
		}
		return { id: "custom", label, installed: true, cliPath: expanded };
	}

	const found = detectEditors(options).find((entry) => entry.id === editor);
	if (!found) {
		throw new Error(`Unknown editor: ${editor}`);
	}
	if (!found.installed) {
		throw new Error(`${found.label} is not installed on this device.`);
	}
	return found;
}

/** Result of checking a custom app or binary path on the Pi host. */
export interface PathCheckResult {
	readonly exists: boolean;
	readonly isDirectory: boolean;
	readonly kind: "app" | "binary" | "missing";
}

/**
 * Checks whether a path exists and what kind of launcher it is: a `.app` bundle directory ("app"), an existing file
 * ("binary"), or missing ("missing"). An existing directory that is not an `.app` bundle is not launchable and is
 * reported as "missing" (with `exists` and `isDirectory` true).
 */
export function checkPath(path: string, home: string = homedir()): PathCheckResult {
	const expanded = expandPath(path, home);
	if (!expanded) return { exists: false, isDirectory: false, kind: "missing" };
	let info: ReturnType<typeof statSync>;
	try {
		info = statSync(expanded);
	} catch {
		return { exists: false, isDirectory: false, kind: "missing" };
	}
	const isDirectory = info.isDirectory();
	if (isDirectory) {
		return {
			exists: true,
			isDirectory: true,
			kind: expanded.toLowerCase().endsWith(".app") ? "app" : "missing",
		};
	}
	return { exists: true, isDirectory: false, kind: "binary" };
}

/** A launch command as an executable and argument list (never a shell string). */
export interface LaunchCommand {
	readonly command: string;
	readonly args: readonly string[];
}

/** Builds the launch command for an editor: CLI first, then the app bundle via the OS opener. */
export function buildLaunchCommand(input: {
	readonly editor: EditorId;
	readonly label: string;
	readonly folder: string;
	readonly appPath?: string;
	readonly cliPath?: string;
	readonly platform?: NodeJS.Platform;
}): LaunchCommand {
	const platform = input.platform ?? process.platform;
	if (input.cliPath) {
		return { command: input.cliPath, args: [input.folder] };
	}
	if (input.appPath) {
		if (platform === "darwin") {
			return { command: "open", args: ["-a", input.appPath, input.folder] };
		}
		if (platform === "win32") {
			return { command: "cmd", args: ["/c", "start", "", input.appPath, input.folder] };
		}
		return { command: input.appPath, args: [input.folder] };
	}
	throw new Error(`${input.label} is not installed on this device.`);
}

/** Runs an executable with an argument list; tests inject a fake runner. */
export type ExecRunner = (command: string, args: readonly string[]) => Promise<void>;

/** The default runner: `execFile` with an argument list, never a shell. */
export async function execFileRunner(command: string, args: readonly string[]): Promise<void> {
	await execFileAsync(command, [...args]);
}

/** Options for launching an editor on a folder. */
export interface LaunchOptions extends ResolveOptions {
	readonly folder: string;
	readonly editor: EditorId;
	readonly run?: ExecRunner;
}

/** Validates the folder, resolves the editor, and launches it on the folder. */
export async function launchEditor(options: LaunchOptions): Promise<{
	readonly editor: EditorId;
	readonly label: string;
	readonly folder: string;
	readonly appPath?: string;
	readonly cliPath?: string;
}> {
	const platform = options.platform ?? process.platform;
	const home = options.home ?? homedir();
	const folder = validateFolder(options.folder, home);
	const resolved = resolveEditor(options.editor, options);
	const launch = buildLaunchCommand({
		editor: resolved.id,
		label: resolved.label,
		folder,
		...(resolved.appPath ? { appPath: resolved.appPath } : {}),
		...(resolved.cliPath ? { cliPath: resolved.cliPath } : {}),
		platform,
	});
	const run = options.run ?? execFileRunner;
	await run(launch.command, launch.args);
	return {
		editor: resolved.id,
		label: resolved.label,
		folder,
		...(resolved.appPath ? { appPath: resolved.appPath } : {}),
		...(resolved.cliPath ? { cliPath: resolved.cliPath } : {}),
	};
}
