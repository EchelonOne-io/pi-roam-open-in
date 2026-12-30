// The Open In plugin on the page: open a session's or project's folder in desktop code editors
// across the session header menu, session side pane, command palette, coding rail row menu, and user preferences.

import { Button, Heading, Input, Link, Stack, Strong, Text } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type Context,
	defineFacet,
	Translations,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Command,
	command,
	ErrorLine,
	KeyboardArrowDownIcon,
	Menu,
	OpenInNewIcon,
	pageHold,
	SettingsIcon,
	useAction,
	useCommand,
	useHeld,
	useMessages,
	usePopup,
	plugin as webPlugin,
} from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { CodingRailActions, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useModalRouteHref } from "@earendil-works/pi-roam/v1/web/kit";
import {
	PreferenceChoice,
	type PreferenceSectionProps,
	preferenceSection,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { ConversationPicker, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type SessionPartProps,
	SessionParts,
	type SideCommandsProps,
	type SidePartProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useState } from "react";
import {
	type CustomApp,
	CustomApps,
	DefaultEditor,
	type EditorDetection,
	type EditorId,
	HiddenEditors,
	OpenInLauncher,
	type OpenResult,
	type PathCheck,
} from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./open-in.module.css";
import { openInPlugin } from "./plugin.ts";
import {
	BUILTIN_EDITOR_IDS,
	type BuiltinEditorId,
	customAppDisplayName,
	customAppLabel,
	type EditorTarget,
	isBuiltinEditorId,
	pickFallbackDefault,
	resolveEditorTarget,
	visibleBuiltins,
} from "./targets.ts";

const openInWeb = webPlugin("brandon.open-in");

/** Side pane token for opening editors inside any session's `+` menu. */
export const OpenInPaneToken = openInWeb.sidePart<undefined>("pane");

const LAUNCHER_PARAMS = {} as const;
const LAUNCHER_READ = ["status"] as const;

type EditorLabelKey =
	| "devin"
	| "devinNext"
	| "vscode"
	| "vscodeInsiders"
	| "cursor"
	| "zed"
	| "antigravity"
	| "windsurf"
	| "customEditor";

const EDITOR_LABEL_KEYS: Record<EditorId, EditorLabelKey> = {
	devin: "devin",
	"devin-next": "devinNext",
	vscode: "vscode",
	"vscode-insiders": "vscodeInsiders",
	cursor: "cursor",
	zed: "zed",
	antigravity: "antigravity",
	windsurf: "windsurf",
	custom: "customEditor",
};

// ---------------------------------------------------------------------------
// Live bridge for non-component callbacks (CodingRailActions)
// ---------------------------------------------------------------------------

type HeldLauncherPlain = {
	openWorkspace: (
		input: {
			workspace: WorkspaceId;
			editor: EditorId;
			customExecutable?: string;
			launchLocally?: boolean;
		},
		ctx: Context,
	) => Promise<OpenResult>;
	checkPath: (input: { path: string }, ctx: Context) => Promise<PathCheck>;
	appIcon: (input: { editor?: EditorId; path?: string }, ctx: Context) => Promise<{ dataUrl?: string }>;
};

let activeLauncher: HeldLauncherPlain | undefined;
let activeEditor = "devin";
let activeCustomApps: readonly CustomApp[] = [];
let activeHiddenEditors: readonly EditorId[] = [];

/** Keeps OpenInLauncher and preferences held for the page's life so rail actions use them immediately. */
function OpenInPageHold() {
	const hold = useHeld(OpenInLauncher, LAUNCHER_PARAMS, LAUNCHER_READ);
	const [editor] = usePreference(DefaultEditor);
	const [customApps] = usePreference(CustomApps);
	const [hiddenEditors] = usePreference(HiddenEditors);
	const plain = hold.kind === "ready" ? (hold.held.plain as unknown as HeldLauncherPlain) : undefined;

	useEffect(() => {
		activeLauncher = plain;
		return () => {
			if (activeLauncher === plain) activeLauncher = undefined;
		};
	}, [plain]);

	useEffect(() => {
		activeEditor = editor;
	}, [editor]);

	useEffect(() => {
		activeCustomApps = customApps;
	}, [customApps]);

	useEffect(() => {
		activeHiddenEditors = hiddenEditors;
	}, [hiddenEditors]);

	return null;
}

// ---------------------------------------------------------------------------
// Command palette definitions
// ---------------------------------------------------------------------------

export const OpenInPaneCommand: Command = {
	id: openInPlugin.id("open-pane"),
	title: messages.message("openInPane"),
	icon: OpenInNewIcon,
};

export const OpenInDevinCommand: Command = {
	id: openInPlugin.id("open-devin"),
	title: messages.message("openInDevin"),
	icon: OpenInNewIcon,
};

export const OpenInDevinNextCommand: Command = {
	id: openInPlugin.id("open-devin-next"),
	title: messages.message("openInDevinNext"),
	icon: OpenInNewIcon,
};

export const OpenInVSCodeCommand: Command = {
	id: openInPlugin.id("open-vscode"),
	title: messages.message("openInVSCode"),
	icon: OpenInNewIcon,
};

export const OpenInVSCodeInsidersCommand: Command = {
	id: openInPlugin.id("open-vscode-insiders"),
	title: messages.message("openInVSCodeInsiders"),
	icon: OpenInNewIcon,
};

export const OpenInCursorCommand: Command = {
	id: openInPlugin.id("open-cursor"),
	title: messages.message("openInCursor"),
	icon: OpenInNewIcon,
};

export const OpenInZedCommand: Command = {
	id: openInPlugin.id("open-zed"),
	title: messages.message("openInZed"),
	icon: OpenInNewIcon,
};

export const OpenInAntigravityCommand: Command = {
	id: openInPlugin.id("open-antigravity"),
	title: messages.message("openInAntigravity"),
	icon: OpenInNewIcon,
};

export const OpenInWindsurfCommand: Command = {
	id: openInPlugin.id("open-windsurf"),
	title: messages.message("openInWindsurf"),
	icon: OpenInNewIcon,
};

export const OpenInCustomCommand: Command = {
	id: openInPlugin.id("open-custom"),
	title: messages.message("openInCustom"),
	icon: OpenInNewIcon,
};

const ALL_COMMANDS: readonly Command[] = [
	OpenInPaneCommand,
	OpenInDevinCommand,
	OpenInDevinNextCommand,
	OpenInVSCodeCommand,
	OpenInVSCodeInsidersCommand,
	OpenInCursorCommand,
	OpenInZedCommand,
	OpenInAntigravityCommand,
	OpenInWindsurfCommand,
	OpenInCustomCommand,
];

/** True for coding rail rows that have an associated folder (Projects and Sessions). */
function isOpenableRailRow(row: RailRow): boolean {
	return (
		row.kind === "workspace" && (row.workspaceKind === Project.name || row.workspaceKind === SessionWorkspace.name)
	);
}

/** Finds the detection state of an editor in the launcher's status. */
function detectionFor(editors: readonly EditorDetection[] | undefined, editor: EditorId) {
	return editors?.find((entry) => entry.id === editor);
}

/** The label for a resolved target: a built-in editor's label or a custom app's name or basename. */
function editorTargetLabel(
	target: EditorTarget,
	customApps: readonly CustomApp[],
	labelFor: (editor: EditorId) => string,
): string {
	if (target.editor === "custom") {
		if (!target.customExecutable) return labelFor("custom");
		const app = customApps.find((entry) => entry.path.trim() === target.customExecutable);
		return app ? customAppDisplayName(app) : customAppLabel(target.customExecutable);
	}
	return labelFor(target.editor);
}

// ---------------------------------------------------------------------------
// Custom app path checks (server-side stat, via checkPath)
// ---------------------------------------------------------------------------

type PathChecker = {
	checkPath: (input: { path: string }, ctx: Context) => Promise<PathCheck>;
};

/** Checks each custom app path on the Pi host and returns the latest result per path. */
function usePathChecks(
	checker: PathChecker | undefined,
	paths: readonly string[],
): Record<string, PathCheck | undefined> {
	const [checks, setChecks] = useState<Record<string, PathCheck | undefined>>({});
	const key = paths.join("\n");

	useEffect(() => {
		if (!checker || key.length === 0) return;
		let cancelled = false;
		for (const path of key.split("\n")) {
			void checker.checkPath({ path }, BACKGROUND_CONTEXT).then(
				(result) => {
					if (!cancelled) setChecks((prev) => ({ ...prev, [path]: result }));
				},
				() => {
					if (!cancelled) {
						setChecks((prev) => ({
							...prev,
							[path]: { exists: false, isDirectory: false, kind: "missing" },
						}));
					}
				},
			);
		}
		return () => {
			cancelled = true;
		};
	}, [checker, key]);

	return checks;
}

// ---------------------------------------------------------------------------
// App icons (extracted on the Pi host, cached in the page)
// ---------------------------------------------------------------------------

type IconFetcher = {
	appIcon: (input: { editor?: EditorId; path?: string }, ctx: Context) => Promise<{ dataUrl?: string }>;
};

/** Module-level icon cache: a data URL, or null for a known miss. */
const appIconCache = new Map<string, string | null>();

/** Fetches app icons for built-in editors and custom app paths, with a module-level cache. */
function useAppIcons(
	fetcher: IconFetcher | undefined,
	editors: readonly EditorId[],
	customPaths: readonly string[],
): Record<string, string | undefined> {
	const [icons, setIcons] = useState<Record<string, string | undefined>>(() => {
		const initial: Record<string, string | undefined> = {};
		for (const id of editors) {
			const cached = appIconCache.get(`editor:${id}`);
			if (cached) initial[`editor:${id}`] = cached;
		}
		for (const path of customPaths) {
			const cached = appIconCache.get(`path:${path}`);
			if (cached) initial[`path:${path}`] = cached;
		}
		return initial;
	});
	const editorKey = editors.join(",");
	const pathKey = customPaths.join("\n");

	useEffect(() => {
		if (!fetcher) return;
		let cancelled = false;
		const requests: { key: string; input: { editor?: EditorId; path?: string } }[] = [
			...editorKey
				.split(",")
				.filter((id) => id.length > 0)
				.map((id) => ({ key: `editor:${id}`, input: { editor: id as EditorId } })),
			...pathKey
				.split("\n")
				.filter((path) => path.length > 0)
				.map((path) => ({ key: `path:${path}`, input: { path } })),
		];
		for (const request of requests) {
			const cached = appIconCache.get(request.key);
			if (cached !== undefined) {
				if (cached) {
					setIcons((prev) => (prev[request.key] === cached ? prev : { ...prev, [request.key]: cached }));
				}
				continue;
			}
			void fetcher.appIcon(request.input, BACKGROUND_CONTEXT).then(
				(result) => {
					const dataUrl = result.dataUrl;
					appIconCache.set(request.key, dataUrl ?? null);
					if (!cancelled && dataUrl) {
						setIcons((prev) => ({ ...prev, [request.key]: dataUrl }));
					}
				},
				() => {
					appIconCache.set(request.key, null);
				},
			);
		}
		return () => {
			cancelled = true;
		};
	}, [fetcher, editorKey, pathKey]);

	return icons;
}

/** An app's real icon when extracted, else the plugin's fallback icon. */
function AppIcon({ src }: { readonly src?: string }) {
	if (!src) return <OpenInNewIcon />;
	return <img alt="" className={styles.appIcon} draggable={false} height={16} src={src} width={16} />;
}

// ---------------------------------------------------------------------------
// Facet entry point
// ---------------------------------------------------------------------------

export default defineFacet((_host, self) => {
	pageHold(self, OpenInPageHold);

	for (const entry of ALL_COMMANDS) {
		command(self, entry);
	}

	self.contribute(SessionParts, [
		{
			slot: "header",
			part: openInPlugin.id("header-open"),
			component: OpenInHeaderButton,
		},
		sidePart({
			token: OpenInPaneToken,
			title: messages.message("title"),
			icon: OpenInNewIcon,
			component: OpenInSidePane,
			placement: "below",
			commands: OpenInSideCommands,
			keepMounted: true,
		}),
	]);

	self.contribute(CodingRailActions, [
		{
			id: openInPlugin.id("rail-open-in"),
			title: messages.message("railOpenIn"),
			icon: OpenInNewIcon,
			order: 72,
			appliesTo: isOpenableRailRow,
			run: async (row, ctx) => {
				if (row.kind !== "workspace") return;
				if (!activeLauncher) throw new Error("Open In launcher is still connecting.");
				const target = resolveEditorTarget(activeEditor, activeCustomApps, activeHiddenEditors);
				await activeLauncher.openWorkspace(
					{
						workspace: row.workspace,
						editor: target.editor,
						...(target.customExecutable ? { customExecutable: target.customExecutable } : {}),
						launchLocally: true,
					},
					ctx,
				);
			},
		},
	]);

	preferenceSection(self, {
		name: "open-in",
		title: messages.message("title"),
		icon: OpenInNewIcon,
		component: OpenInSettingsSection,
	});

	self.contribute(Translations, messages.translations);
});

// ---------------------------------------------------------------------------
// Open In settings page (Your preferences → Open In)
// ---------------------------------------------------------------------------

function OpenInSettingsSection(_props: PreferenceSectionProps) {
	const { t } = useMessages(messages);
	const [defaultEditor, setDefaultEditor] = usePreference(DefaultEditor);
	const [customApps, setCustomApps] = usePreference(CustomApps);
	const [hiddenEditors, setHiddenEditors] = usePreference(HiddenEditors);
	const hold = useHeld(OpenInLauncher, LAUNCHER_PARAMS, LAUNCHER_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const status = hold.kind === "ready" ? hold.held.data.status : undefined;
	const action = useAction(held);

	const [name, setName] = useState("");
	const [path, setPath] = useState("");

	const visible = visibleBuiltins(hiddenEditors);
	const hiddenList = BUILTIN_EDITOR_IDS.filter((id) => hiddenEditors.includes(id));
	const customPaths = customApps.map((app) => app.path);
	const checks = usePathChecks(held?.plain, customPaths);
	const icons = useAppIcons(held?.plain, BUILTIN_EDITOR_IDS, customPaths);

	const installedBuiltin = (id: BuiltinEditorId) => Boolean(detectionFor(status?.editors, id)?.installed);
	const defaultTarget = resolveEditorTarget(defaultEditor, customApps, hiddenEditors);
	const effectiveDefault =
		defaultTarget.editor === "custom" ? (defaultTarget.customExecutable ?? "") : defaultTarget.editor;

	const options: { value: string; label: string }[] = [];
	const seen = new Set<string>();
	const addOption = (optionValue: string, optionLabel: string) => {
		if (seen.has(optionValue)) return;
		seen.add(optionValue);
		options.push({ value: optionValue, label: optionLabel });
	};
	for (const id of visible) {
		addOption(id, t(EDITOR_LABEL_KEYS[id]));
	}
	for (const app of customApps) {
		addOption(app.path, customAppDisplayName(app));
	}
	if (
		effectiveDefault.length > 0 &&
		!isBuiltinEditorId(effectiveDefault) &&
		effectiveDefault !== "custom" &&
		!seen.has(effectiveDefault)
	) {
		addOption(effectiveDefault, customAppLabel(effectiveDefault));
	}

	const hideBuiltin = (id: BuiltinEditorId) => {
		void action.run(async (ctx) => {
			if (hiddenEditors.includes(id)) return;
			const before = resolveEditorTarget(defaultEditor, customApps, hiddenEditors);
			const nextHidden = [...hiddenEditors, id];
			await setHiddenEditors(nextHidden, ctx);
			if (before.editor === id && !before.customExecutable) {
				await setDefaultEditor(pickFallbackDefault(nextHidden, customApps, installedBuiltin), ctx);
			}
		});
	};

	const restoreBuiltin = (id: BuiltinEditorId) => {
		void action.run(async (ctx) => {
			await setHiddenEditors(
				hiddenEditors.filter((entry) => entry !== id),
				ctx,
			);
		});
	};

	const restoreAll = () => {
		void action.run(async (ctx) => {
			await setHiddenEditors([], ctx);
		});
	};

	const removeCustom = (targetPath: string) => {
		void action.run(async (ctx) => {
			const before = resolveEditorTarget(defaultEditor, customApps, hiddenEditors);
			const nextApps = customApps.filter((app) => app.path !== targetPath);
			await setCustomApps(nextApps, ctx);
			if (before.editor === "custom" && before.customExecutable === targetPath) {
				await setDefaultEditor(pickFallbackDefault(hiddenEditors, nextApps, installedBuiltin), ctx);
			}
		});
	};

	const addApp = () => {
		const trimmedName = name.trim();
		const trimmedPath = path.trim();
		void action.run(async (ctx) => {
			if (trimmedPath.length === 0) {
				throw new Error(t("pathRequired"));
			}
			if (!held) throw new Error("Open In launcher is still connecting.");
			const check = await held.plain.checkPath({ path: trimmedPath }, ctx);
			if (check.kind === "missing") {
				throw new Error(t("pathNotFound", trimmedPath));
			}
			const matchedHidden = hiddenList.find((id) => {
				const detection = detectionFor(status?.editors, id);
				return detection?.appPath?.trim() === trimmedPath || detection?.cliPath?.trim() === trimmedPath;
			});
			if (matchedHidden) {
				await setHiddenEditors(
					hiddenEditors.filter((entry) => entry !== matchedHidden),
					ctx,
				);
				setName("");
				setPath("");
				return;
			}
			if (customApps.some((app) => app.path.trim() === trimmedPath)) {
				throw new Error(t("pathAlreadyAdded"));
			}
			await setCustomApps([...customApps, { name: trimmedName, path: trimmedPath }], ctx);
			setName("");
			setPath("");
		});
	};

	return (
		<div className={styles.settingsRoot}>
			<div className={styles.settingsGroup}>
				<PreferenceChoice<string>
					description={t("prefDefaultEditorDesc")}
					label={t("prefDefaultEditor")}
					onPick={(next, ctx) => setDefaultEditor(next, ctx)}
					options={options}
					value={effectiveDefault}
				/>
			</div>

			<div className={styles.settingsGroup}>
				<Heading level={3}>{t("appsHeading")}</Heading>
				<Text>{t("appsDesc")}</Text>
				{visible.length === 0 && customApps.length === 0 ? <Text>{t("noApps")}</Text> : null}
				<div className={styles.editorList}>
					{visible.map((id) => {
						const detection = detectionFor(status?.editors, id);
						const installed = Boolean(detection?.installed);
						const appPath = detection?.appPath ?? detection?.cliPath ?? "";
						const isDefault = defaultTarget.editor === id && !defaultTarget.customExecutable;
						return (
							<div className={styles.editorRow} key={id}>
								<span className={styles.settingsAppMeta}>
									<AppIcon src={icons[`editor:${id}`]} />
									<Strong>{t(EDITOR_LABEL_KEYS[id])}</Strong>
									{isDefault ? <span className={styles.menuBadge}>{t("defaultBadge")}</span> : null}
								</span>
								<span className={styles.editorMeta}>
									<span
										className={`${styles.badge} ${installed ? styles.badgeInstalled : styles.badgeMissing}`}
									>
										{installed ? t("installed") : t("notDetected")}
									</span>
									{appPath ? <span className={styles.editorPath}>{appPath}</span> : null}
									<Button
										density="compact"
										disabled={!held}
										hierarchy="tertiary"
										onClick={() => hideBuiltin(id)}
										pending={action.pending}
									>
										{t("remove")}
									</Button>
								</span>
							</div>
						);
					})}
					{customApps.map((app) => {
						const check = checks[app.path];
						const missing = check?.kind === "missing";
						const isDefault = defaultTarget.editor === "custom" && defaultTarget.customExecutable === app.path;
						return (
							<div className={styles.editorRow} key={app.path}>
								<span className={styles.settingsAppMeta}>
									<AppIcon src={icons[`path:${app.path}`]} />
									<Strong>{customAppDisplayName(app)}</Strong>
									{isDefault ? <span className={styles.menuBadge}>{t("defaultBadge")}</span> : null}
								</span>
								<span className={styles.editorMeta}>
									<span className={`${styles.badge} ${missing ? styles.badgeMissing : styles.badgeInstalled}`}>
										{check === undefined ? t("checking") : missing ? t("notFound") : t("installed")}
									</span>
									<span className={styles.editorPath}>{app.path}</span>
									<Button
										density="compact"
										disabled={!held}
										hierarchy="tertiary"
										onClick={() => removeCustom(app.path)}
										pending={action.pending}
									>
										{t("remove")}
									</Button>
								</span>
							</div>
						);
					})}
				</div>
				<div className={styles.customAppAddRow}>
					<div className={styles.customAppNameInput}>
						<Input
							onChange={(e) => setName(e.target.value)}
							placeholder={t("customAppNamePlaceholder")}
							value={name}
						/>
					</div>
					<div className={styles.customPathInput}>
						<Input
							onChange={(e) => setPath(e.target.value)}
							placeholder={t("prefCustomPathPlaceholder")}
							value={path}
						/>
					</div>
					<Button
						density="compact"
						disabled={!held}
						hierarchy="secondary"
						onClick={addApp}
						pending={action.pending}
					>
						{t("add")}
					</Button>
				</div>
				<ErrorLine text={action.error} />
			</div>

			{hiddenList.length > 0 ? (
				<div className={styles.settingsGroup}>
					<div className={styles.headerRow}>
						<Heading level={3}>{t("hiddenHeading")}</Heading>
						<Button
							density="compact"
							disabled={!held}
							hierarchy="secondary"
							onClick={restoreAll}
							pending={action.pending}
						>
							{t("restoreAll")}
						</Button>
					</div>
					<Text>{t("hiddenDesc")}</Text>
					<div className={styles.editorList}>
						{hiddenList.map((id) => (
							<div className={styles.editorRow} key={id}>
								<span className={styles.settingsAppMeta}>
									<AppIcon src={icons[`editor:${id}`]} />
									<Strong>{t(EDITOR_LABEL_KEYS[id])}</Strong>
								</span>
								<Button
									density="compact"
									disabled={!held}
									hierarchy="secondary"
									onClick={() => restoreBuiltin(id)}
									pending={action.pending}
								>
									{t("restore")}
								</Button>
							</div>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Session header dropdown menu
// ---------------------------------------------------------------------------

function OpenInHeaderButton({ session, conversation }: SessionPartProps) {
	const { t } = useMessages(messages);
	const [defaultEditor] = usePreference(DefaultEditor);
	const [customApps] = usePreference(CustomApps);
	const [hiddenEditors] = usePreference(HiddenEditors);
	const hold = useHeld(OpenInLauncher, LAUNCHER_PARAMS, LAUNCHER_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const status = hold.kind === "ready" ? hold.held.data.status : undefined;
	const action = useAction(held);
	const popup = usePopup();
	const modalHref = useModalRouteHref();
	const manageHref = modalHref(MeModalRoute, ["open-in"]);
	const location = useConversationLocation(session, conversation);
	const folder = location.kind === "ready" ? location.chosen?.folder : undefined;
	const customPaths = customApps.map((app) => app.path);
	const visible = visibleBuiltins(hiddenEditors);
	const checks = usePathChecks(held?.plain, customPaths);
	const icons = useAppIcons(held?.plain, visible, customPaths);
	const [feedback, setFeedback] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!feedback) return;
		const timer = window.setTimeout(() => setFeedback(null), 2500);
		return () => window.clearTimeout(timer);
	}, [feedback]);

	useEffect(() => {
		if (!error) return;
		const timer = window.setTimeout(() => setError(null), 5000);
		return () => window.clearTimeout(timer);
	}, [error]);

	if (!folder || !held) return null;

	const defaultTarget = resolveEditorTarget(defaultEditor, customApps, hiddenEditors);
	const defaultLabel = editorTargetLabel(defaultTarget, customApps, (id) => t(EDITOR_LABEL_KEYS[id]));
	const defaultIcon =
		defaultTarget.editor === "custom"
			? defaultTarget.customExecutable
				? icons[`path:${defaultTarget.customExecutable}`]
				: undefined
			: icons[`editor:${defaultTarget.editor}`];

	const launch = (editor: EditorId, label: string, customExecutable?: string) => {
		setError(null);
		setFeedback(null);
		void action.run(async (ctx) => {
			try {
				await held.plain.openFolder(
					{
						folder,
						editor,
						...(customExecutable ? { customExecutable } : {}),
						launchLocally: true,
					},
					ctx,
				);
				setFeedback(t("openedIn", label));
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
			}
		});
	};

	const displayError = error ?? action.error;

	return (
		<span className={styles.headerButtonWrap}>
			<Button
				density="compact"
				hierarchy="tertiary"
				iconStart={<AppIcon src={defaultIcon} />}
				onClick={() => launch(defaultTarget.editor, defaultLabel, defaultTarget.customExecutable)}
				pending={action.pending}
				title={`Open in ${defaultLabel} — ${folder}`}
			>
				{feedback ?? t("title")}
			</Button>
			<Menu.Root popup={popup}>
				<Menu.Trigger
					render={
						<button
							aria-label={t("chooseEditor")}
							className={styles.chevronTrigger}
							title={t("chooseEditor")}
							type="button"
						/>
					}
				>
					<KeyboardArrowDownIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup className={styles.menu}>
							<div className={styles.menuFolder} title={folder}>
								<span className={styles.menuFolderLabel}>{t("menuFolderLabel")}</span>
								<span className={styles.menuFolderPath}>{folder}</span>
							</div>
							<Menu.Separator />
							<Menu.Group>
								<Menu.GroupLabel>{t("editorsGroup")}</Menu.GroupLabel>
								{visible.map((id) => {
									const detection = detectionFor(status?.editors, id);
									const installed = Boolean(detection?.installed);
									const isDefault = defaultTarget.editor === id && !defaultTarget.customExecutable;
									const label = t(EDITOR_LABEL_KEYS[id]);
									return (
										<Menu.Item
											className={styles.menuItem}
											disabled={!installed || action.pending}
											endAdornment={
												isDefault ? (
													<span className={styles.menuBadge}>{t("defaultBadge")}</span>
												) : undefined
											}
											icon={<AppIcon src={icons[`editor:${id}`]} />}
											key={id}
											onClick={() => launch(id, label)}
											title={
												installed
													? (detection?.appPath ?? detection?.cliPath ?? label)
													: t("notDetectedHint")
											}
										>
											{label}
											{installed ? null : <span className={styles.menuHint}>{t("notDetected")}</span>}
										</Menu.Item>
									);
								})}
							</Menu.Group>
							{customApps.length > 0 ? (
								<>
									<Menu.Separator />
									<Menu.Group>
										<Menu.GroupLabel>{t("appsGroup")}</Menu.GroupLabel>
										{customApps.map((app) => {
											const label = customAppDisplayName(app);
											const check = checks[app.path];
											const missing = check?.kind === "missing";
											const isDefault =
												defaultTarget.editor === "custom" && defaultTarget.customExecutable === app.path;
											return (
												<Menu.Item
													className={styles.menuItem}
													disabled={missing || action.pending}
													endAdornment={
														isDefault ? (
															<span className={styles.menuBadge}>{t("defaultBadge")}</span>
														) : undefined
													}
													icon={<AppIcon src={icons[`path:${app.path}`]} />}
													key={app.path}
													onClick={() => launch("custom", label, app.path)}
													title={app.path}
												>
													{label}
													{missing ? (
														<span className={styles.menuHint}>{t("notFound")}</span>
													) : check === undefined ? (
														<span className={styles.menuHint}>{t("checking")}</span>
													) : null}
												</Menu.Item>
											);
										})}
									</Menu.Group>
								</>
							) : null}
							<Menu.Separator />
							<Menu.LinkItem className={styles.menuItem} closeOnClick href={manageHref} icon={<SettingsIcon />}>
								{t("managePaths")}
							</Menu.LinkItem>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{displayError ? (
				<span className={styles.headerError} role="alert">
					{displayError}
				</span>
			) : null}
		</span>
	);
}

// ---------------------------------------------------------------------------
// Session command palette handlers
// ---------------------------------------------------------------------------

function OpenInSideCommands({ session, conversation, open }: SideCommandsProps<undefined>) {
	const [defaultEditor] = usePreference(DefaultEditor);
	const [customApps] = usePreference(CustomApps);
	const [hiddenEditors] = usePreference(HiddenEditors);
	const hold = useHeld(OpenInLauncher, LAUNCHER_PARAMS, LAUNCHER_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const location = useConversationLocation(session, conversation);
	const folder = location.kind === "ready" ? location.chosen?.folder : undefined;
	const visible = visibleBuiltins(hiddenEditors);

	const launcherFor = useCallback(
		(editor: EditorId, customExecutable?: string) => {
			if (!held || !folder) return undefined;
			return () =>
				action.run(async (ctx) => {
					await held.plain.openFolder(
						{
							folder,
							editor,
							...(customExecutable ? { customExecutable } : {}),
							launchLocally: true,
						},
						ctx,
					);
				});
		},
		[action, folder, held],
	);

	const customLauncher = useCallback(() => {
		if (!held || !folder) return undefined;
		const first = customApps.find((app) => app.path.trim().length > 0);
		const target: EditorTarget = first
			? { editor: "custom", customExecutable: first.path }
			: resolveEditorTarget(defaultEditor, customApps, hiddenEditors);
		return () =>
			action.run(async (ctx) => {
				await held.plain.openFolder(
					{
						folder,
						editor: target.editor,
						...(target.customExecutable ? { customExecutable: target.customExecutable } : {}),
						launchLocally: true,
					},
					ctx,
				);
			});
	}, [action, customApps, defaultEditor, folder, held, hiddenEditors]);

	useCommand(OpenInPaneCommand, () => open());
	useCommand(OpenInDevinCommand, visible.includes("devin") ? launcherFor("devin") : undefined);
	useCommand(OpenInDevinNextCommand, visible.includes("devin-next") ? launcherFor("devin-next") : undefined);
	useCommand(OpenInVSCodeCommand, visible.includes("vscode") ? launcherFor("vscode") : undefined);
	useCommand(
		OpenInVSCodeInsidersCommand,
		visible.includes("vscode-insiders") ? launcherFor("vscode-insiders") : undefined,
	);
	useCommand(OpenInCursorCommand, visible.includes("cursor") ? launcherFor("cursor") : undefined);
	useCommand(OpenInZedCommand, visible.includes("zed") ? launcherFor("zed") : undefined);
	useCommand(OpenInAntigravityCommand, visible.includes("antigravity") ? launcherFor("antigravity") : undefined);
	useCommand(OpenInWindsurfCommand, visible.includes("windsurf") ? launcherFor("windsurf") : undefined);
	useCommand(OpenInCustomCommand, customLauncher());

	return null;
}

// ---------------------------------------------------------------------------
// Session side pane (editor picker with Installed / Not detected badges)
// ---------------------------------------------------------------------------

function OpenInSidePane({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const [selectedValue, setSelectedValue] = usePreference(DefaultEditor);
	const [customApps] = usePreference(CustomApps);
	const [hiddenEditors] = usePreference(HiddenEditors);
	const hold = useHeld(OpenInLauncher, LAUNCHER_PARAMS, LAUNCHER_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const status = hold.kind === "ready" ? hold.held.data.status : undefined;
	const action = useAction(held);
	const modalHref = useModalRouteHref();
	const manageHref = modalHref(MeModalRoute, ["open-in"]);
	const visible = visibleBuiltins(hiddenEditors);
	const checks = usePathChecks(
		held?.plain,
		customApps.map((app) => app.path),
	);
	const icons = useAppIcons(
		held?.plain,
		visible,
		customApps.map((app) => app.path),
	);

	const [pickedConversation, setPickedConversation] = useState<ConversationKey>(conversation);
	const location = useConversationLocation(session, pickedConversation);
	const folder = location.kind === "ready" ? location.chosen?.folder : undefined;

	const [notice, setNotice] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		setPickedConversation(conversation);
	}, [conversation]);

	const selectValue = (next: string) => {
		setError(null);
		setNotice(null);
		void action.run(async (ctx) => {
			await setSelectedValue(next, ctx);
		});
	};

	const target = resolveEditorTarget(selectedValue, customApps, hiddenEditors);
	const targetName = editorTargetLabel(target, customApps, (id) => t(EDITOR_LABEL_KEYS[id]));
	const selectedBuiltin = target.editor === "custom" ? undefined : target.editor;
	const selectedDetection = selectedBuiltin ? detectionFor(status?.editors, selectedBuiltin) : undefined;
	const selectedCustomCheck =
		target.editor === "custom" && target.customExecutable ? checks[target.customExecutable] : undefined;
	const selectedInstalled =
		target.editor === "custom"
			? Boolean(target.customExecutable) && selectedCustomCheck?.kind !== "missing"
			: Boolean(selectedDetection?.installed);

	const openFolder = () => {
		if (!held || !folder) return;
		setError(null);
		setNotice(null);
		void action.run(async (ctx) => {
			try {
				await held.plain.openFolder(
					{
						folder,
						editor: target.editor,
						...(target.customExecutable ? { customExecutable: target.customExecutable } : {}),
						launchLocally: true,
					},
					ctx,
				);
				setNotice(t("openedIn", targetName));
			} catch (err) {
				setError(err instanceof Error ? err.message : String(err));
			}
		});
	};

	return (
		<div className={styles.pane}>
			<div className={styles.headerRow}>
				<Stack gap="small">
					<Heading level={3}>{t("title")}</Heading>
					<Text>{t("paneSubtitle")}</Text>
				</Stack>
				<ConversationPicker onPick={setPickedConversation} session={session} value={pickedConversation} />
			</div>

			<ErrorLine text={error ?? action.error} />
			{notice ? <div className={styles.statusNotice}>{notice}</div> : null}

			<Stack gap="small">
				<Strong>{t("folderHeading")}</Strong>
				{location.kind === "loading" ? (
					<Text>{t("loadingFolder")}</Text>
				) : folder ? (
					<div className={styles.folderBox}>{folder}</div>
				) : (
					<Text>{t("noFolder")}</Text>
				)}
			</Stack>

			<div className={styles.card}>
				<div className={styles.cardHead}>
					<Strong>{t("editorLabel")}</Strong>
					<span className={`${styles.badge} ${selectedInstalled ? styles.badgeInstalled : styles.badgeMissing}`}>
						{selectedInstalled ? t("installed") : t("notDetected")}
					</span>
				</div>

				<div className={styles.editorList}>
					{visible.map((id) => {
						const detection = detectionFor(status?.editors, id);
						const installed = Boolean(detection?.installed);
						const path = detection?.appPath ?? detection?.cliPath ?? "";
						const selected = target.editor === id && !target.customExecutable;
						return (
							<div className={styles.editorRow} key={id}>
								<Button
									density="compact"
									hierarchy={selected ? "primary" : "secondary"}
									iconStart={<AppIcon src={icons[`editor:${id}`]} />}
									onClick={() => selectValue(id)}
								>
									{t(EDITOR_LABEL_KEYS[id])}
								</Button>
								<span className={styles.editorMeta}>
									<span
										className={`${styles.badge} ${installed ? styles.badgeInstalled : styles.badgeMissing}`}
									>
										{installed ? t("installed") : t("notDetected")}
									</span>
									{path ? <span className={styles.editorPath}>{path}</span> : null}
								</span>
							</div>
						);
					})}
					{customApps.map((app) => {
						const check = checks[app.path];
						const missing = check?.kind === "missing";
						const selected = target.editor === "custom" && target.customExecutable === app.path;
						return (
							<div className={styles.editorRow} key={app.path}>
								<Button
									density="compact"
									hierarchy={selected ? "primary" : "secondary"}
									iconStart={<AppIcon src={icons[`path:${app.path}`]} />}
									onClick={() => selectValue(app.path)}
								>
									{customAppDisplayName(app)}
								</Button>
								<span className={styles.editorMeta}>
									<span className={`${styles.badge} ${missing ? styles.badgeMissing : styles.badgeInstalled}`}>
										{check === undefined ? t("checking") : missing ? t("notFound") : t("installed")}
									</span>
									<span className={styles.editorPath}>{app.path}</span>
								</span>
							</div>
						);
					})}
				</div>

				{!selectedInstalled ? <Text>{t("notInstalledHint")}</Text> : null}

				<div className={styles.buttonRow}>
					<Button
						density="compact"
						disabled={!folder || !held || !selectedInstalled}
						hierarchy="primary"
						iconStart={<OpenInNewIcon />}
						onClick={openFolder}
						pending={action.pending}
					>
						{t("openIn", targetName)}
					</Button>
				</div>

				<Text>
					<Link href={manageHref}>{t("managePathsHint")}</Link>
				</Text>
			</div>
		</div>
	);
}
