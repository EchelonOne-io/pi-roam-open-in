// Shared contract for the Open In plugin: preferences, schemas, types, and the server-side OpenInLauncher object.

import {
	arr,
	bool,
	method,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { openInPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/** Which desktop editor to open a folder in. */
export const EditorIdSchema = oneOf(
	"devin",
	"devin-next",
	"vscode",
	"vscode-insiders",
	"cursor",
	"zed",
	"antigravity",
	"windsurf",
	"custom",
);
export type EditorId = Static<typeof EditorIdSchema>;

/** Detection state of one editor on the Pi host: whether it is installed and where its app/CLI lives. */
export const EditorDetectionSchema = obj({
	id: EditorIdSchema,
	label: str(),
	installed: bool(),
	appPath: opt(str()),
	cliPath: opt(str()),
});
export type EditorDetection = Static<typeof EditorDetectionSchema>;

/** Detection state of every built-in editor on the Pi host. */
export const OpenInStatusSchema = obj({
	editors: arr(EditorDetectionSchema),
	platform: str(),
});
export type OpenInStatus = Static<typeof OpenInStatusSchema>;

/** Result of an open request. */
export const OpenResultSchema = obj({
	editor: EditorIdSchema,
	folder: str(),
	appPath: opt(str()),
	cliPath: opt(str()),
	launchedLocally: bool(),
});
export type OpenResult = Static<typeof OpenResultSchema>;

/** A custom app or binary the person added in settings. */
export const CustomAppSchema = obj({
	name: str({ max: 128 }),
	path: str({ max: 1024 }),
});
export type CustomApp = Static<typeof CustomAppSchema>;

/** Result of checking whether a custom app or binary path exists on the Pi host. */
export const PathCheckSchema = obj({
	exists: bool(),
	isDirectory: bool(),
	kind: oneOf("app", "binary", "missing"),
});
export type PathCheck = Static<typeof PathCheckSchema>;

/** An app's icon as a PNG data URL, or none when it could not be extracted. */
export const AppIconSchema = obj({
	dataUrl: opt(str()),
});
export type AppIcon = Static<typeof AppIconSchema>;

/**
 * User preference: which editor opens from the header menu's default, the side pane, commands, and sidebar.
 * The value is a built-in editor id (`devin`, `devin-next`, `vscode`, `vscode-insiders`, `cursor`, `zed`,
 * `antigravity`, `windsurf`), a custom app path, `custom:<path>`, or `custom` (the first custom app).
 */
export const DefaultEditor = openInPlugin.preference<string>("default-editor", {
	version: 1,
	schema: str({ max: 1024 }),
	default: "devin",
});

/** User preference: custom `.app` bundles and binaries offered in the Open In menu, pane, and Default editor. */
export const CustomApps = openInPlugin.preference<CustomApp[]>("custom-apps", {
	version: 1,
	schema: arr(CustomAppSchema),
	default: [],
});

/** User preference: built-in editors hidden from the menu, side pane, picker, settings, and commands. */
export const HiddenEditors = openInPlugin.preference<EditorId[]>("hidden-editors", {
	version: 1,
	schema: arr(EditorIdSchema),
	default: [],
});

/** Server-side launcher for desktop code editors, admitted to signed-in people. */
export const OpenInLauncher = openInPlugin.remote("launcher", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {
		status: OpenInStatusSchema,
	},
	methods: {
		openFolder: method(
			obj({
				folder: str({ min: 1, max: 4096 }),
				editor: EditorIdSchema,
				customExecutable: opt(str({ max: 1024 })),
				launchLocally: opt(bool()),
			}),
			OpenResultSchema,
		),
		openWorkspace: method(
			obj({
				workspace: WorkspaceId,
				editor: EditorIdSchema,
				customExecutable: opt(str({ max: 1024 })),
				launchLocally: opt(bool()),
			}),
			OpenResultSchema,
		),
		checkPath: method(obj({ path: str({ max: 1024 }) }), PathCheckSchema),
		appIcon: method(
			obj({
				editor: opt(EditorIdSchema),
				path: opt(str({ max: 1024 })),
			}),
			AppIconSchema,
		),
	},
});
