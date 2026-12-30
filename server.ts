// The Open In plugin on the server: registers user preferences and serves the OpenInLauncher remote object.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	deny,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { iconDataUrlForPath } from "./app-icons.ts";
import { CustomApps, DefaultEditor, type EditorId, HiddenEditors, OpenInLauncher } from "./contract.ts";
import {
	buildLaunchCommand,
	checkPath,
	detectEditors,
	expandPath,
	launchEditor,
	resolveEditor,
	validateFolder,
} from "./open-in-os.ts";

const NOT_PERSON = deny("open-in: only a signed-in person may open an editor");

/** Resolves the working folder for a session or project workspace. */
async function resolveWorkspaceFolder(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<string | null> {
	const principal = ctx.principal as PiRoamPrincipal;

	// First check if this workspace is a session with an Agent thing that has a live location.
	try {
		const session = workspace as unknown as SessionId;
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
		try {
			const answer = await until(access.answer, (value) => value !== undefined, ctx);
			if (answer !== null) {
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
				try {
					const own = await until(agent.location, (value) => value !== undefined, ctx);
					if (own?.folder) return own.folder;
				} finally {
					agent.release();
				}
			}
		} finally {
			access.release();
		}
	} catch {
		// Fall through to nearestDefaults (e.g. for Project workspaces).
	}

	// Fall back to nearest session defaults (where Project stores its start folder).
	try {
		const defaults = await nearestDefaults(workspace, ctx);
		if (defaults.location?.kind === "folder" && defaults.location.location.folder) {
			return defaults.location.location.folder;
		}
	} catch {
		// No defaults accessible.
	}

	return null;
}

async function openFolderTarget(input: {
	readonly folder: string;
	readonly editor: EditorId;
	readonly customExecutable?: string;
	readonly launchLocally: boolean;
}) {
	const resolveInput = {
		...(input.customExecutable === undefined ? {} : { customExecutable: input.customExecutable }),
	};

	if (!input.launchLocally) {
		const folder = validateFolder(input.folder);
		const resolved = resolveEditor(input.editor, resolveInput);
		buildLaunchCommand({
			editor: resolved.id,
			label: resolved.label,
			folder,
			...(resolved.appPath ? { appPath: resolved.appPath } : {}),
			...(resolved.cliPath ? { cliPath: resolved.cliPath } : {}),
		});
		return {
			editor: resolved.id,
			folder,
			...(resolved.appPath ? { appPath: resolved.appPath } : {}),
			...(resolved.cliPath ? { cliPath: resolved.cliPath } : {}),
			launchedLocally: false,
		};
	}

	const result = await launchEditor({
		folder: expandPath(input.folder),
		editor: input.editor,
		...resolveInput,
	});
	return {
		editor: result.editor,
		folder: result.folder,
		...(result.appPath ? { appPath: result.appPath } : {}),
		...(result.cliPath ? { cliPath: result.cliPath } : {}),
		launchedLocally: true,
	};
}

export default defineFacet((host, self) => {
	self.contribute(Preferences, [DefaultEditor, CustomApps, HiddenEditors]);

	host.serve(
		OpenInLauncher,
		() => {
			const status = constant({
				editors: detectEditors(),
				platform: process.platform,
			});
			return {
				status,
				openFolder: ({ folder, editor, customExecutable, launchLocally = true }) =>
					openFolderTarget({
						folder,
						editor,
						...(customExecutable === undefined ? {} : { customExecutable }),
						launchLocally,
					}),
				openWorkspace: async ({ workspace, editor, customExecutable, launchLocally = true }, ctx) => {
					const folder = await resolveWorkspaceFolder(workspace, ctx);
					if (!folder) {
						throw new Error("No folder is configured for this project or session.");
					}
					return openFolderTarget({
						folder,
						editor,
						...(customExecutable === undefined ? {} : { customExecutable }),
						launchLocally,
					});
				},
				checkPath: async ({ path }) => checkPath(path),
				appIcon: async ({ editor, path }) => {
					try {
						let target: string | undefined;
						if (path !== undefined && path.trim().length > 0) {
							target = expandPath(path);
						} else if (editor !== undefined && editor !== "custom") {
							const detected = detectEditors().find((entry) => entry.id === editor);
							target = detected?.appPath ?? detected?.cliPath;
						}
						if (!target) return {};
						const dataUrl = await iconDataUrlForPath(target);
						return dataUrl ? { dataUrl } : {};
					} catch {
						return {};
					}
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
});
