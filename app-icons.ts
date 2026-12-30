// Extracts a desktop app's icon on macOS: resolves its `.app` bundle, finds the .icns/.png in
// Contents/Resources, converts it to a 64x64 PNG with sips, and caches the data URL. Never uses a shell.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Injectable dependencies for icon extraction; tests pass fakes so nothing real is read or executed. */
export interface AppIconOptions {
	readonly platform?: NodeJS.Platform;
	readonly exists?: (path: string) => boolean;
	readonly readDir?: (dir: string) => readonly string[];
	readonly readPlist?: (plistPath: string) => Promise<string | undefined>;
	readonly readFile?: (path: string) => Buffer;
	readonly statMtimeMs?: (path: string) => number;
	readonly convertIcns?: (icnsPath: string) => Promise<Buffer | undefined>;
}

interface ResolvedDeps {
	readonly platform: NodeJS.Platform;
	readonly exists: (path: string) => boolean;
	readonly readDir: (dir: string) => readonly string[];
	readonly readPlist: (plistPath: string) => Promise<string | undefined>;
	readonly readFile: (path: string) => Buffer;
	readonly statMtimeMs: (path: string) => number;
	readonly convertIcns: (icnsPath: string) => Promise<Buffer | undefined>;
}

async function defaultReadPlist(plistPath: string): Promise<string | undefined> {
	try {
		const { stdout } = await execFileAsync("plutil", ["-convert", "json", "-o", "-", plistPath]);
		return stdout;
	} catch {
		return undefined;
	}
}

async function defaultConvertIcns(icnsPath: string): Promise<Buffer | undefined> {
	const tmpPng = join(tmpdir(), `pi-roam-open-in-${randomUUID()}.png`);
	try {
		await execFileAsync("sips", ["-s", "format", "png", "-Z", "64", icnsPath, "--out", tmpPng]);
		return readFileSync(tmpPng);
	} catch {
		return undefined;
	} finally {
		try {
			unlinkSync(tmpPng);
		} catch {
			// The temp file may not have been written.
		}
	}
}

function resolveDeps(options: AppIconOptions): ResolvedDeps {
	return {
		platform: options.platform ?? process.platform,
		exists: options.exists ?? existsSync,
		readDir: options.readDir ?? ((dir) => readdirSync(dir)),
		readPlist: options.readPlist ?? defaultReadPlist,
		readFile: options.readFile ?? ((path) => readFileSync(path)),
		statMtimeMs: options.statMtimeMs ?? ((path) => statSync(path).mtimeMs),
		convertIcns: options.convertIcns ?? defaultConvertIcns,
	};
}

/**
 * Resolves the `.app` bundle containing `inputPath`, using the literal path (never realpath through symlinks).
 * A path that ends in `.app` is returned when it exists; otherwise parent directories are walked for a `*.app`
 * segment (e.g. `/Applications/Cursor.app/Contents/Resources/app/bin/cursor` → `/Applications/Cursor.app`).
 */
export function resolveAppBundle(inputPath: string, options: AppIconOptions = {}): string | undefined {
	const exists = options.exists ?? existsSync;
	const trimmed = inputPath.trim().replace(/[\\/]+$/, "");
	if (trimmed.length === 0) return undefined;
	if (/\.app$/i.test(trimmed)) {
		return exists(trimmed) ? trimmed : undefined;
	}
	const parts = trimmed.split(/[\\/]/);
	for (let index = parts.length - 1; index >= 0; index -= 1) {
		const part = parts[index];
		if (part === undefined || !/\.app$/i.test(part)) continue;
		const candidate = parts.slice(0, index + 1).join("/");
		if (candidate.length > 0 && exists(candidate)) return candidate;
	}
	return undefined;
}

/**
 * Finds the icon file inside a `.app` bundle's `Contents/Resources`: `CFBundleIconFile`, then `CFBundleIconName`,
 * then the first `*.icns` in Resources.
 */
export async function findIconFile(appPath: string, options: AppIconOptions = {}): Promise<string | undefined> {
	const deps = resolveDeps(options);
	const resources = join(appPath, "Contents", "Resources");
	const plistPath = join(appPath, "Contents", "Info.plist");

	let iconFile: string | undefined;
	let iconName: string | undefined;
	try {
		const json = await deps.readPlist(plistPath);
		if (json) {
			const parsed = JSON.parse(json) as { CFBundleIconFile?: unknown; CFBundleIconName?: unknown };
			if (typeof parsed.CFBundleIconFile === "string" && parsed.CFBundleIconFile.trim().length > 0) {
				iconFile = parsed.CFBundleIconFile.trim();
			}
			if (typeof parsed.CFBundleIconName === "string" && parsed.CFBundleIconName.trim().length > 0) {
				iconName = parsed.CFBundleIconName.trim();
			}
		}
	} catch {
		// Fall through to the Resources scan.
	}

	if (iconFile) {
		for (const candidate of [
			join(resources, iconFile),
			join(resources, `${iconFile}.icns`),
			join(resources, `${iconFile}.png`),
		]) {
			if (deps.exists(candidate)) return candidate;
		}
	}
	if (iconName) {
		for (const candidate of [
			join(resources, `${iconName}.icns`),
			join(resources, `${iconName}.png`),
			join(resources, iconName),
		]) {
			if (deps.exists(candidate)) return candidate;
		}
	}

	try {
		const entries = deps.readDir(resources);
		const icns = entries
			.filter((entry) => entry.toLowerCase().endsWith(".icns"))
			.sort()
			.at(0);
		if (icns) return join(resources, icns);
	} catch {
		// No Resources directory.
	}
	return undefined;
}

interface IconCacheEntry {
	readonly mtimeMs: number;
	readonly dataUrl: string | undefined;
}

const iconCache = new Map<string, IconCacheEntry>();

/** Clears the module-level icon cache (tests). */
export function clearIconCache(): void {
	iconCache.clear();
}

/**
 * Returns a `data:image/png;base64,…` icon for the `.app` bundle containing `inputPath`, or undefined. Results are
 * cached by icon path and mtime, including negative results. Never throws; non-macOS returns undefined.
 */
export async function iconDataUrlForPath(inputPath: string, options: AppIconOptions = {}): Promise<string | undefined> {
	const deps = resolveDeps(options);
	if (deps.platform !== "darwin") return undefined;
	try {
		const bundle = resolveAppBundle(inputPath, options);
		if (!bundle) return undefined;
		const iconPath = await findIconFile(bundle, options);
		if (!iconPath) return undefined;
		const mtimeMs = deps.statMtimeMs(iconPath);
		const key = `${iconPath}\0${mtimeMs}`;
		const cached = iconCache.get(key);
		if (cached) return cached.dataUrl;

		let dataUrl: string | undefined;
		try {
			const lower = iconPath.toLowerCase();
			const bytes = lower.endsWith(".png")
				? deps.readFile(iconPath)
				: lower.endsWith(".icns")
					? await deps.convertIcns(iconPath)
					: undefined;
			if (bytes && bytes.length > 0) {
				dataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
			}
		} catch {
			dataUrl = undefined;
		}
		iconCache.set(key, { mtimeMs, dataUrl });
		return dataUrl;
	} catch {
		return undefined;
	}
}
