// Pure editor-target helpers shared by the server and the page (no Node imports).

import type { CustomApp, EditorId } from "./contract.ts";

/** The built-in editor ids, in the order the UI lists them. */
export const BUILTIN_EDITOR_IDS = [
	"devin",
	"devin-next",
	"vscode",
	"vscode-insiders",
	"cursor",
	"zed",
	"antigravity",
	"windsurf",
] as const;

/** A built-in editor id. */
export type BuiltinEditorId = (typeof BUILTIN_EDITOR_IDS)[number];

/** Whether a DefaultEditor value names a built-in editor. */
export function isBuiltinEditorId(value: string): value is BuiltinEditorId {
	return (BUILTIN_EDITOR_IDS as readonly string[]).includes(value);
}

/** The label derived from a custom app or binary path: its basename without `.app`. */
export function customAppLabel(path: string): string {
	const trimmed = path.trim().replace(/[\\/]+$/, "");
	const base = trimmed.split(/[\\/]/).pop() ?? "";
	const withoutApp = base.replace(/\.app$/i, "");
	return withoutApp.length > 0 ? withoutApp : "Custom Editor";
}

/** The name shown for a custom app: its configured name, else the label derived from its path. */
export function customAppDisplayName(app: CustomApp): string {
	const name = app.name.trim();
	return name.length > 0 ? name : customAppLabel(app.path);
}

/** What the launcher remote methods take: a built-in editor id, or `custom` with a path. */
export interface EditorTarget {
	readonly editor: EditorId;
	readonly customExecutable?: string;
}

/** The built-in editors visible when `hidden` are removed, in the standard UI order. */
export function visibleBuiltins(hidden: readonly EditorId[]): BuiltinEditorId[] {
	const hiddenSet = new Set<string>(hidden);
	return BUILTIN_EDITOR_IDS.filter((id) => !hiddenSet.has(id));
}

/** Whether a DefaultEditor value names a built-in editor that is hidden. */
export function isHiddenBuiltin(value: string, hidden: readonly EditorId[]): boolean {
	const trimmed = value.trim();
	return isBuiltinEditorId(trimmed) && hidden.includes(trimmed);
}

/**
 * Picks a launch target when the current default is removed: the first visible installed built-in (preferring
 * Devin when visible), else the first visible custom app, else Devin.
 */
export function pickFallbackTarget(
	hidden: readonly EditorId[],
	customApps: readonly CustomApp[],
	installed: (id: BuiltinEditorId) => boolean = () => true,
): EditorTarget {
	const visible = visibleBuiltins(hidden);
	if (visible.includes("devin") && installed("devin")) return { editor: "devin" };
	const installedVisible = visible.find((id) => installed(id));
	if (installedVisible) return { editor: installedVisible };
	const firstCustom = customApps.find((app) => app.path.trim().length > 0);
	if (firstCustom) return { editor: "custom", customExecutable: firstCustom.path };
	return { editor: "devin" };
}

/** The DefaultEditor preference value for `pickFallbackTarget`. */
export function pickFallbackDefault(
	hidden: readonly EditorId[],
	customApps: readonly CustomApp[],
	installed: (id: BuiltinEditorId) => boolean = () => true,
): string {
	const target = pickFallbackTarget(hidden, customApps, installed);
	return target.editor === "custom" && target.customExecutable ? target.customExecutable : target.editor;
}

/**
 * Resolves a DefaultEditor preference value to a launch target. The value is a built-in editor id, a custom app
 * path, `custom:<path>`, or `custom` (the first configured custom app). A hidden built-in resolves to the fallback.
 */
export function resolveEditorTarget(
	value: string,
	customApps: readonly CustomApp[],
	hidden: readonly EditorId[] = [],
): EditorTarget {
	const trimmed = value.trim();
	if (isBuiltinEditorId(trimmed)) {
		if (!hidden.includes(trimmed)) return { editor: trimmed };
		return pickFallbackTarget(hidden, customApps);
	}
	if (trimmed.startsWith("custom:")) {
		const path = trimmed.slice("custom:".length).trim();
		return path.length > 0 ? { editor: "custom", customExecutable: path } : firstCustomTarget(customApps);
	}
	if (trimmed === "custom") return firstCustomTarget(customApps);
	if (trimmed.length === 0) return { editor: "devin" };
	const matching = customApps.find((app) => app.path.trim() === trimmed);
	return { editor: "custom", customExecutable: matching ? matching.path : trimmed };
}

function firstCustomTarget(customApps: readonly CustomApp[]): EditorTarget {
	const first = customApps.find((app) => app.path.trim().length > 0);
	return first ? { editor: "custom", customExecutable: first.path } : { editor: "devin" };
}
