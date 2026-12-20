# Developer notes (F1)

Development only. Press F1 in the game under `npm run dev` to send a note about what is on screen.

1. F1 takes a picture of the game (the note window and the Dev tools button are never in it) and opens a small window.
2. Type a note. Enter or Send saves it, Shift+Enter adds a line, Esc closes the window without saving.
3. Each note is a pair in `.devnotes/` (git-ignored): `<time>.png` and `<time>.json`. The JSON holds the note, screen, map,
   putt, ball, recent errors, temporary tuning overrides, and the branch and commit being played.

A solo round, its timer included, stands still while the window is open. An online room cannot stop for other players, so there
only your own input is blocked. If the HUD cannot be drawn, the picture shows the 3D view alone (`hudInScreenshot: false`).

## Processing notes

Run `/devnotes` in a Claude Code session in the same checkout. Each note gets one fix and one commit with the note in its
message; the summary and commit go into the JSON, and its status becomes `processed` so it is not handled again. To undo a fix:
`git revert <commit>`.

The command uses these, which also work by hand:

| Command | Effect |
| --- | --- |
| `node tools/devnotes/main.mjs list` | New notes, oldest first (`--all` includes processed ones) |
| `node tools/devnotes/main.mjs show <id>` | One note and its screenshot path |
| `node tools/devnotes/main.mjs commit <id> --subject "..." --summary "..."` | Commits the staged fix and marks the note processed; refuses on main |
| `node tools/devnotes/main.mjs close <id> --summary "..."` | Marks it processed without a commit |

## Where it lives

- [src/devtools/dev-chat.js](../src/devtools/dev-chat.js): F1, the picture (`html-to-image`, a development dependency) and the window.
- [src/devtools/pausable-clock.js](../src/devtools/pausable-clock.js) and [src/devtools/error-log.js](../src/devtools/error-log.js).
- [tools/devnotes/](../tools/devnotes): the dev-server endpoint (this computer and the game page only) and the notes on disk.
- [.claude/commands/devnotes.md](../.claude/commands/devnotes.md): the command.

`npm run build` fails if any of it reaches the players' build.
