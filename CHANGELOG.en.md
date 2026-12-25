# Changelog

Every notable change to WujoAgent is recorded here. Vietnamese version: `CHANGELOG.md`. The two files must stay in step; agent.wujo.dev/en/changelog is built from them.

## [1.1.0] - 2026-12-25

### Added

- Attach photos and files: the **+** button next to the input takes a photo, picks photos or picks files (up to 10 files, 25 MB in total per message). Files are stored on your computer for Claude to read.
- **Edit** a sent message and **Regenerate** an answer. The conversation restarts from that message; the old version stays available with Previous / Next. Files Claude changed on the computer are not restored.
- Answers show full formatting: tables, lists, quotes, links, and highlighted code blocks with a copy button.
- **Preview** HTML pages, SVG images and Markdown documents that Claude writes, inside the app.
- **Copy**, **Read aloud** and **Share** any answer; share the whole conversation from the settings.
- **Voice conversation**: tap **Talk** while the input is empty. The app listens, sends what you said to Claude, reads the answer aloud and listens again; tap the circle to interrupt. Vietnamese and English, using the phone's own speech recognition and voices. Not available in Expo Go, and on the web only over HTTPS or localhost.
- **Recent chats**: every conversation in every folder, searchable by name and content, with or without accents. Content search covers only sessions opened through the app.
- Rename and pin conversations: the ⋯ button or a long press.
- Choose Claude's thinking effort in the model picker.
- Light, dark or system appearance.
- Suggestions in a new session, and a button to jump to the latest message.

### Changed

- New chats created in the app start in **Auto** mode: Claude approves safe actions itself and asks only when unsure. Change it on the Mode line above the input. Existing sessions keep their mode.
- This version of the app needs server 1.1.0. On the computer run `wa update`, then run `wa serve` again.
- Long-pressing a session now opens its actions (including Remove from the app) instead of asking to remove it at once.

## [1.0.11] - 2026-11-21

### Added

- An **Edit** button on each server in the app: change the display name, address, port or token without removing and re-adding it. The chosen root folder and notification settings are kept. On save the app tries to connect with the new details; if it cannot, it shows the error and offers **Save anyway** (useful when you are outside the server's network). An empty token field keeps the current token.

## [1.0.10] - 2026-11-19

### Added

- The `wa restart` command: stops the running WujoAgent server and VS Code for the web, even a stuck one that still holds its port, and starts them again in the background. `wa restart serve` or `wa restart code` restarts just one. VS Code for the web comes back with the folder and port of the last `wa code`. The command does not stop a foreign process that holds the port, and does not change the Tailscale configuration.

### Changed

- When `wa code` reports that the port is in use, the message now names the fix: `wa restart code`.

## [1.0.9] - 2026-11-18

### Added

- The `wa startup on` command: the machine runs `wa serve` whenever you sign in, with no terminal to open. Add `--code [folder]` to start VS Code for the web as well. `wa startup off` removes it, `wa startup` shows the state. It only uses your own account's start-up mechanism (the Startup folder on Windows, a LaunchAgent on macOS, autostart on Linux) and needs no administrator rights.

## [1.0.8] - 2026-11-18

### Added

- The `wa code [folder]` command: runs VS Code for the web on your computer with the Claude Code extension, so you can open the same Claude sessions as in VS Code from another machine's browser. VS Code for the web listens only on the computer itself and has its own token; other devices come in through `tailscale serve` (HTTPS, inside your tailnet only, not on the internet), turned on with `wa code --tailscale`. VS Code must already be installed. Note: whoever can reach this address gets a terminal and the files on the machine, not just a chat box.

### Fixed

- Changing the token twice within the same millisecond no longer leaves the server on the old token.

## [1.0.7] - 2026-11-15

### Changed

- The `wa` command and everything `wa serve` prints (help, notices, errors) now default to English instead of Vietnamese. Error messages the server sends to the app still follow the app's language; a request that names no language gets the server's language.

### Added

- Choose the server's language at install time: add `--wa-lang=vi` (or `en`) to the `npm install -g` command. Change it later with `wa lang vi` / `wa lang en`, or set the `WA_LANG` environment variable. `wa update` keeps the existing choice.

## [1.0.6] - 2026-11-15

### Changed

- A message sent while Claude is working no longer waits for the turn to end: it goes straight into the running turn and Claude reads it at its next step (right after the current tool finishes), so a change of mind takes effect at once. The message stays in the waiting row until Claude has actually received it, then becomes a row in the history. If the turn is stopped before the message arrives, it is sent as the next turn.

### Added

- Change the token: the **Change token** button under ⚙ → Server, or the `wa token --reset` command. The old token stops working at once, with no server restart; the device that pressed the button gets the new token automatically, while other devices must scan the QR code again and stop receiving push notifications.

## [1.0.5] - 2026-11-15

### Added

- The server tells you when an update is out: `wa serve` prints a one-line reminder, and `wa version` shows the installed and latest versions.
- `wa update` installs the latest version. The server never updates or restarts itself; after updating, run `wa serve` again.
- The app shows the server version under ⚙ and warns when the server on your computer is older than the app needs.
- Turn the update check off with the environment variable `WA_NO_UPDATE_CHECK=1`.

## [1.0.4] - 2026-11-15

### Added

- You can see what Claude is thinking: a summary of its thinking streams in while it works, and stays in the history as a "Thinking" row you tap to expand.

## [1.0.3] - 2026-11-15

### Changed

- You can send messages while Claude is working: they are queued and sent as the next turn when the current one ends. Tapping Stop sends the queued messages right away. The queue can be cancelled.
- The chat shows what Claude is doing (thinking, writing, which tool is running) and how long the turn has been going.
- Opening the keyboard no longer pushes the end of the conversation out of view; if you scrolled up to read, the list no longer jumps back to the end.

## [1.0.2] - 2026-11-15

### Changed

- With a session open on the phone, continuing it on the computer (VS Code, terminal) now shows up on the phone after a few seconds, without leaving and reopening. Only completed messages appear, not text still being typed.
- The permission card is now a popup in the middle of the screen instead of a row in the chat; it can be minimised to read the conversation before deciding.

### Fixed

- The app froze on iPhone after opening a file from the "files changed by this session" list.
- The slash-command suggestions were covered by the "Mode" line.
- The Android build failed after Vietnamese permission texts were added for iOS.

## [1.0.1] - 2026-11-15

### Changed

- The QR code now points to `agent.wujo.dev/add`: scanning it with the iPhone camera opens the installed app directly. Without the app, that page offers to open the app or use the web version on your own computer.
- The token and computer addresses still sit after the `#` in the link, so they are never sent to `agent.wujo.dev`.

### Added

- The app picks Vietnamese or English from the device language; error messages from the computer follow the same language.
- A `..` row at the top of folder lists to go up to the parent folder.
- Push notifications (optional, off by default): get notified when Claude finishes or needs approval while the app does not have that session open. A notification shows only the project folder name. Needs the app from TestFlight or the APK; iPhone only for now.
- **Auto** permission mode: Claude approves safe actions itself and asks only when unsure.

### Fixed

- The diff view reported "file is outside this repo" when the folder was written with a Windows 8.3 short name.

## [1.0.0] - 2026-11-15

First release.

### Server on your computer

- `wujoagent serve` runs a small server on the machine that has Claude Code; your phone connects straight to it over your local network or Tailscale.
- Each turn runs through the Claude Agent SDK and asks permission for every action, as in VS Code: allow once, always allow, or deny.
- Reads the Claude Code sessions already in each project folder, including ones started in VS Code or a terminal, and lets you continue them.
- Git view: branch, ahead and behind counts, changed files with added and removed lines, per-file diff; fetch, pull (fast-forward only), push.
- Prints a QR code for adding the computer to the app; `wujoagent qr` prints it again.
- Every API call needs a token; more than ten wrong guesses in a minute blocks that address for a while.

### Phone app

- Add a computer by scanning a QR code or typing its IP, port and token.
- Pick a root folder, see projects with their session counts, sort by activity, modified date or name.
- Chat shows the answer as it streams, permission cards, and a Stop button.
- Choose model and permission mode per session.
- Type `/` to see the project's commands and skills.
- Settings sheet: context percentage, 5-hour and 7-day limits, MCP server status.
- See which files a session changed and the diff of each one.
- Runs on iOS, Android and in the browser.
