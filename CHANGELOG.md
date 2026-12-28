# Changelog

## 0.6.1

### Fixed

- On Windows, `record` checks for Google Chrome before setup and links to the installer if it is missing. Machine-wide and per-user installs work. Other commands still work without Chrome.
- Installing Torinao in a plain HTML project no longer prevents `init` from finding its static site. The default static server listens on loopback.
- Demo instructions now explain static builds and recordings with no saved data. Relative builds no longer get a misleading hosting path.

## 0.6.0

### Added

- **Live demos.** `torinao demo <name>` turns a recording and your built app into a folder that any static host can show. People use your real app without a login, a server or paid AI calls. Questions that were not recorded are refused with a hint, never answered with something else.
- **Pages behind a server login.** `login` in `shots.yml` signs in with a test account before filming, which many Next.js apps need. The password comes from an environment variable or a GitHub secret.
- **Live connections.** `record` saves the messages of WebSockets, with secrets taken out, and films and demos play them back.
- **MP4.** `torinao mp4 <name>` turns a finished film into a video for X and other places.
- A live demo lists everything from the recording that becomes public, and it never replaces a folder it did not make.

### Fixed

- **Short secrets in streamed answers** (server-sent events, or one JSON per line) are now found by their name, as they already were in other answers. Names such as `pwd`, `auth` and `accessKey` count as well. Recordings made with 0.5.3 or earlier may still hold them, so look through those files or record again.
- An answer that cannot be checked for secrets is not saved.
- Secrets in the browser's own database are found by their name in more cases. If your app keeps its login there, as Firebase does, and you recorded with an earlier version, look through the file again.

### Changed

- When a step names something that is on the page but hidden, such as a button that moved into a menu, the message says so.

### Known limits

- Live demos do not work for apps whose own server makes the pages. Firestore has not been tried.

## 0.5.3

### Added

- Films follow a page of your app that opens in a new tab.
- `type` sets colour, date, time and slider fields, and `record` writes them down. The browser's own picker is not shown.

## 0.5.2

### Fixed

- A recorded click on a label made of two pieces, such as "Compare modes" next to "1/3 run", is found again when the film is made.

## 0.5.1

### Fixed

- The recorder now removes credentials from more embedded Base64 values and handles email addresses containing a plus sign. Review saved recordings before sharing them. Automatic cleaning can still miss secrets.
- Replay keeps ordinary query filters distinct and finds saved responses for URLs containing IDs followed by file extensions.
- Cleaning numeric session IDs preserves valid JSON. Long values are faster to process, and fewer dates and SVG paths are mistaken for secrets.
- Torinao stops the app when the terminal closes or you interrupt the command. Browser startup failures now give clearer guidance, including the matching Playwright install command.

If you recorded with 0.5.0, check existing recordings before sharing them. Upgrading does not clean previously saved files.

## 0.5.0

First public release.

### Added

- **Record your real app.** `torinao record <name>` opens a browser window. Sign in, use your app once, and press Stop and save. The clicks become steps in `shots.yml`, and the server's answers are saved, so the film needs no login, server or paid AI call afterwards.
- **Secrets are taken out** of saved answers: passwords, tokens, API keys, login cookies, email addresses and random-looking codes. Names, pictures and other text stay. No automatic cleaning finds everything, so read the file before you commit it.
- **Films.** Click, type, choose, upload, press, hover, scroll and wait, as WebP or GIF, with a drawn cursor and optional zoom. The same app always gives the same film.
- **Screenshots** in light and dark, for desktop, tablet and phone, of a page or one part of it. Hide or redact what should not be seen.
- **One command to start.** `torinao init` finds your app, writes `shots.yml`, marks your README and adds the GitHub Action. It overwrites nothing.
- **GitHub Action.** Pull requests get one comment with every picture before and after. After a merge, the new pictures are committed. The job that runs your app cannot write to your repository.

### Known limits

- Pages a server builds only after checking a login cookie, and WebSockets, cannot be recorded.
- Recording on Ubuntu 23.10 or newer needs Google Chrome installed.
- Google may refuse sign-in in the recording window.
- Windows is untested. Films cannot be saved as MP4 yet.
