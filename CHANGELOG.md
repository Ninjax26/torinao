# Changelog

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
