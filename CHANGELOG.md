# Changelog

## [0.1.0]

- Initial release: open a project's or session's folder in Devin Desktop, Devin Desktop Next, VS Code, VS Code Insiders, Cursor, Zed, Antigravity, Windsurf, or a custom editor from the session header, the Open In side pane, the command palette, the coding rail row menu, and preferences.
- Session header button is now a dropdown menu listing every editor with its installed state, marking the default, showing feedback, and linking to application paths in preferences.
- Session header is now a split control: a ghost **Open In** button that opens the default editor directly, plus a separate borderless chevron that opens the polished editor menu (folder header, real app icons, `Default` pill, `Applications` group).
- Real app icons are extracted from `.app` bundles on the Pi host (`appIcon` remote method, cached 64×64 PNG data URLs) and shown in the header menu, side pane, and custom-app settings; paths without an `.app` bundle fall back to the plugin icon.
- Open In now has its own preferences page (Your preferences → Open In) with Default editor, Apps (built-ins + custom apps with icons, badges, Remove, and an Add form), and Hidden editors (Restore / Restore all); built-in editors can be removed from the menu, side pane, picker, and commands, and removing the current default picks a sensible remaining app.
- Settings support multiple custom apps (name + path) with server-side path validation and `Installed` / `Not found` badges; `Default editor` can be a built-in editor or any custom app.
