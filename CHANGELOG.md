# Changelog

## 0.9.3

### Security

- **Passwords and phone numbers outside JSON were kept,** such as `login(password: "...")` in a GraphQL query, the fields of an HTML
  form, XML and tables. Their names now count there too.
- **More private numbers are found:** fields such as `contactNumber`, `phones`, `bankAccount` and `passport`, several numbers in one field,
  a phone or card that is an object of its own, `wa.me` links, and US social security numbers. Other secrets in a field for
  phones, such as an email next to the number, are taken out too.
- **Run `npx torinao clean` once** to do the same in the recordings you already have. What was pushed before stays in the Git history.

### Fixed

- **Side by side on a phone: the change was out of view.** The version that follows now scrolls to what changed, and an app with a
  layout for phones shows that one and is not made smaller.
- **Side by side: a version that could not follow stays marked as out of step** until you start over. Before, the note went away
  after a few seconds, and the next difference looked like a mistake in the new version.
- Side by side: after "Before" was pressed, the old version filled only half of its room.
- When the browser stops halfway, every picture that is missing is named, and the message says what to try.
- A live demo says so when an answer already holds something from earlier in the recording that the visitor has not done. For
  example, a list with a new item in it, when they only removed another one.

## 0.9.2

### Security

- **Recordings kept phone numbers, cards and bank accounts.** `torinao record` now replaces them with others of the same length, and
  also PAN, Aadhaar and UPI ids. It takes out card security codes, passport and tax numbers, the code in links that reset a
  password or accept an invitation, and keys such as the secret half of an AWS key, which was often only half removed.
- **Run `npx torinao clean` once** to do the same in the recordings you already have. What was pushed before stays in the Git history.
- A number that nothing marks as private still looks like any other. Read the file before you commit it.

### Changed

- Pictures are taken several at a time, one for each processor core and up to four. With four at once, eight pictures of a small
  app took 4.8 seconds instead of 9.7, and four short films 12 instead of 21. `atOnce` in `shots.yml` sets how many, and
  `atOnce: 1` is as before. A film that uses your real server still has the app to itself.

### Fixed

- **On a busy computer, an animation could be one frame late.** A few milliseconds of real time reached the page while it loaded, so a
  picture of a canvas could change although nothing had changed. The clock of the page now stands still from the start.
- A long id that happens to add up like a card number is not taken for one.

## 0.9.1

### Security

- **Side by side: text from your server could run as code.** If a saved answer contained `</script>`, for example in a comment that
  someone else had written, the rest of it became part of the page. On a pull request it stayed inside GitHub's own frame.
  Opened as a file or on a website, it could change the page. If you made such a page with 0.9.0 and put it somewhere yourself,
  make it again. Pages on pull requests are made again with the next push. Live demos were not affected.
- Each version now runs in a frame of its own that cannot reach the page around it, and the page has rules that keep it from
  loading or sending anything.

## 0.9.0

### Added

- **`torinao compare --pr` shows the old and the new version of your app on every pull request, and both can be used.** What you
  click or type in one also happens in the other. It needs no preview server, because the recording answers. The page is in
  GitHub's new Artifacts tab, and a comment leads to it.
- Things are found in the other version by their words. If something is not there, or is there more than once, nothing is
  pressed, and the page says so.
- `torinao compare --before <folder>` makes the same page on your computer, as one file.
- Two GitHub Actions for your own workflow: `Ninjax26/torinao/compare@v0` and `Ninjax26/torinao/compare/publish@v0`.

### Fixed

- A live demo did not start inside a frame that is kept apart from its page (`sandbox` without `allow-same-origin`).

## 0.8.1

### Fixed

- **A live demo no longer leaves a visitor on an empty page.** Many apps do not expect a failed answer, and stop when a visitor does something that was not recorded. The demo now notices an empty page, and the crash pages of Next.js and React Router. It says why the app stopped, names what was recorded, and offers "Start over".

## 0.8.0

### Added

- **`torinao demo --pages` puts a live demo on GitHub Pages.** It writes a workflow that makes the demo again on every push, and adds a "Try the live demo" button to your README. Nothing is online until you push. If the repository already has a Pages site, it stops and says how to put the demo inside that one.
- **Every demo is tried before it is saved.** Torinao opens it in a new browser with your server out of reach and repeats the recorded steps. If one does not work, it says which, and the demo you had stays. `--no-test` leaves this out.
- **The label of a demo can link to you,** with `demo: { link: ... }` in `shots.yml`. When it is opened, it also says "Made with Torinao", which `credit: false` leaves out.
- `--at /my-project/` says which folder of a site the demo will be in. A build made for another folder is refused, because the page would stay empty.
- A GitHub Action for your own workflow: `Ninjax26/torinao/demo@v0`.
- **A note when a step fits more than one thing on the page,** such as after adding a second "Export" button. Before, the first was clicked without a word. `strict: true` makes it a mistake, in films and when a demo is tried.
- `record` says which steps are found only by their place on the page, because those go wrong most easily.

### Fixed

- A thing with exactly the name in a step now comes before one that only contains it. With `click: Export`, a button "Export settings" could be clicked instead of a link "Export", even right after recording.
- The browser's own questions, such as "Are you sure?", wait for your answer while you record. Before, they were answered with Cancel at once. Films and demo tests press OK.

### Changed

- `torinao demo` now needs the browser, which it downloads once. If the browser does not start, the demo is made without being tried, and a note says so.

## 0.7.0

### Added

- **One broken step no longer stops everything.** The other pictures are still taken and saved, and all failures are listed together at the end.
- **Pull requests say what could not be taken.** The comment names the picture and the step. If you set up the GitHub Action before, copy the new `if:` line of the `publish` job from the README.
- **A renamed button is pointed out.** When a step finds nothing, the message names the nearest button, link or field on the page. With `redact`, it does not, so that nothing you covered ends up in a message.
- `torinao run <name>` and `torinao check <name>` take only one picture or film.
- `torinao clean` takes secrets out of recordings that an older version made. `torinao demo` warns when that is needed.
- A skill for coding agents: `npx skills add Ninjax26/torinao`.
- `torinao --version`, and a short answer to a mistyped command, option, setting or name.

### Fixed

- **More secrets are taken out of recordings:** values that are named by the field next to them, as in `{"key": "password", "value": "..."}` and lists of headers, passwords inside addresses such as `postgres://app:...@db`, private keys, recovery codes, and keys of npm, Hugging Face, Shopify, SendGrid, DigitalOcean and webhooks. Run `torinao clean` once to take them out of recordings you already have.
- Labels such as "Forgot your password?" no longer turn into `removed-by-torinao` when an app loads its texts from its server.
- Recording a film on another computer no longer marks all older pictures as taken there.
- `init` and `record` check for mistakes before they download the browser, and `torinao` downloads it by itself on a computer that does not have it.
- `init` finds an app that only says "Server running on port 3000", and picks the page when the same command also starts an API.
- A number without quotes, such as `text: 2024`, gets a message that says to add them.
- A README does not point at a picture that does not exist yet.
- **Two servers with the same address, such as `/status`, no longer get each other's answers without a word.** In films and in live demos, the server that was asked comes first. New recordings also remember which server was the app's own. A film says when it had to use the answer to a different request.
- Pictures are written after the last one was taken, so stopping halfway leaves all files as they were. Pictures from another system are only replaced together, once every one can be taken.
- `torinao demo` keeps the old demo when making a new one fails, and does not replace a folder in which you changed or added something. A demo made by an older version has to be deleted once, or get another folder with `--out`.
- Emptying a field is recorded, and can be written as `text: ""`. Spaces before and after a text are kept.
- `init` writes down the exact name of your README, such as `readme.md`, which matters on GitHub and Linux.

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
