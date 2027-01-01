<a href="https://ninjax26.github.io/torinao/"><img alt="torinao: record your app once, everything else follows" src="docs/banner.png" width="100%"></a>

[![Tests](https://github.com/Ninjax26/torinao/actions/workflows/test.yml/badge.svg)](https://github.com/Ninjax26/torinao/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0f6b4a)](LICENSE)
![Works on macOS, Linux and Windows](https://img.shields.io/badge/macOS%20%7C%20Linux%20%7C%20Windows-2456e6)

**Record your app once. From that one recording you get:**

- **README films that follow your design.** They are made again every time it changes.
- **A live demo with no server.** People click and type by themselves, with no signup.
- **Old and new, side by side, on a pull request.** Click in one version, and the other follows.

It runs on your computer. Passwords, keys, emails, phone numbers and card numbers that it recognises are replaced
[before anything is saved](#privacy).

<a href="https://ninjax26.github.io/torinao-pages-test/"><img alt="Try the live demo" src="docs/live-demo.svg" height="40"></a>
<a href="https://ninjax26.github.io/torinao/compare.html"><img alt="Use old and new at once" src="docs/compare.svg" height="40"></a>

Both open a small sample app whose server is switched off. Make them for yours: [live demo](#give-your-app-a-live-demo),
[side by side](#compare-two-versions-by-clicking).

[Website](https://ninjax26.github.io/torinao/) · [45-second video](https://ninjax26.github.io/torinao/torinao.mp4) · [Start](#start) · [Record your app](#film-your-real-app-login-and-all) · [Live demo](#give-your-app-a-live-demo) · [Compare versions](#compare-two-versions-by-clicking) · [GitHub Action](#let-github-do-it) · [Privacy](#privacy) · [Limits](#what-it-cannot-do-yet)

![The same invoice app before and after a redesign. In both films a cursor makes the same clicks, although the button has moved.](docs/before-after.webp)

Both films come from one short file of steps. The button moved, the layout changed, and the clicks still work, because
Torinao looks for the words on the page and not for a place on the screen.

You ship a new design, and the README still shows the old one. Retaking every screenshot and demo film by hand is dull,
so nobody does it. With Torinao:

1. You show it once: a page, or a few clicks through your app.
2. You change your app and open a pull request.
3. A comment shows every picture before and after. Merge, and your README has the new ones.

**Good for** web apps with a README, docs or landing page that shows the app. **Not for** phone or desktop apps, or a video
you will never retake.

## Measured

| | Torinao | Compared with |
|---|---|---|
| Pictures that change although the app did not | **0 of 120** | 120 of 120 with plain Playwright |
| The same for films | **0 of 10** | |
| Size of a 12-second film | **0.85 MB** as WebP | 4.1 MB as GIF |
| Eight pictures, four at a time | **4.8 seconds** | 9.7 seconds one by one |
| Time on GitHub for one film with four steps | 66 to 88 seconds | |

Pictures: three pages of one portfolio site in light and dark, taken 20 times each on macOS. Torinao asks a page for reduced
motion, so the snow that falls on that site was switched off and is not part of this result. Films: 2 films, made 5 times
each. Speed: a small sample app on a computer with two cores. Your app will differ.

## Start

In your project's folder:

```sh
npx torinao init
```

It starts your app, finds its address and pages, checks for dark mode, writes `shots.yml` and takes the first pictures.
It adds a picture marker to your README. At the root of a Git repository it also adds the GitHub Action unless you
pass `--no-action`. It leaves existing workflow files alone. If you already have `shots.yml`, run `npx torinao` instead.

If Torinao cannot find the start command, use `npx torinao init --start "make dev"`. For an app already running at
a known address, use `npx torinao init --url http://localhost:8080`.

## Use it

`shots.yml` lists your pictures:

```yaml
start: npm run dev
url: http://localhost:3000
themes: [light, dark]

shots:
  - name: home
  - name: pricing
    page: /pricing
    devices: [desktop, phone]
```

Mark where a picture goes in your README:

```md
<!-- torinao:home -->
<!-- /torinao -->
```

Then run `npx torinao`. It starts your app, takes the pictures, saves the ones that changed in `docs/shots`,
and fills in the README. `npx torinao check` saves nothing and exits with 1 if a picture is out of date.

Several pictures are taken at the same time, one for each processor core and up to four. If your app cannot keep up, put
`atOnce: 1` in `shots.yml`.

While you work on one of them, `npx torinao run pricing` takes only that one. If a picture cannot be taken, the others still
are, and the message says which step failed and what the page has instead.

**With a coding agent,** such as Claude Code, Codex or Cursor: `npx skills add Ninjax26/torinao` teaches it to write the steps,
film them and put them right when a button changes.

## Film your real app, login and all

```sh
npx torinao record workspace
```

On Windows, install [Google Chrome](https://google.com/chrome) before recording.

A browser window opens. Sign in, go to where the film should begin, and press Enter in the terminal. Use your app once.
Press **Stop and save**. That is the whole script: Torinao writes your clicks and typing into `shots.yml` and
films them.

When there are responses or browser state to replay, it saves them in `.torinao/workspace.json`. From then on the film needs **no login, no
server and no paid AI calls**, here or on GitHub, and shows the same data every time. Only your front end runs.

- **Your login stays yours.** You sign in yourself, and that part is not recorded. See [Privacy](#privacy).
- App not running here? Record on your live site: `npx torinao record workspace --from https://your-app.com`
- New features ask new questions. If your app wants an answer that was not saved, Torinao says so, and you record again.

## Give your app a live demo

[Try one first](https://ninjax26.github.io/torinao-pages-test/): add a tea called Oolong, or remove Assam. GitHub Pages hosts it, and
[this repository](https://github.com/Ninjax26/torinao-pages-test) has everything that makes it.

```sh
npm run build          # or however you build your app
npx torinao demo workspace
```

This copies your built app into `demo-site` with the recorded data. In an interactive terminal, open the printed
local URL to try it. In CI or with redirected output, the command only makes and tries it.

Making the demo again keeps the old one if something fails. If you changed or added something in that folder, Torinao does not
replace it. Delete the folder, or use another one with `--out demo-site-new`. The same goes for a demo from before 0.7.0.

- **Check the recording first.** The shot needs an `answers` file in `shots.yml`. Typing into a form that only changes
  the page can produce a film without saving any responses. If your app loads data, trigger that request after you
  start recording. For a fully static app with no data to replay, you can serve the built files directly.
- **Use a static build.** Vite normally writes `dist`. For SvelteKit, use `adapter-static` and prerender your pages.
  For plain HTML, copy just the public files into `dist`, including `index.html`. For another output folder, use
  `npx torinao demo workspace --build path/to/folder`. Keep private files and recordings outside the build folder.

It is your real app and not a video: people click, type and scroll by themselves. The recording answers instead of your
server, so there is **no signup, no server to run and no AI bill**.

- **It is tried before you see it.** Torinao opens the finished demo in a new browser, with your server out of reach, and
  repeats what you recorded. If a step does not work, the message says which one, and the demo you had stays as it is. Leave this out with `--no-test`.
- **Only what you recorded works.** Someone who asks for anything else is told so, and is shown the nearest thing that was
  recorded. They never get the answer to a different question. So record a few good examples, not just one.
  If your app stops because of it and leaves an empty page, the visitor gets a "Start over" button.
- **It follows the visitor.** A new item shows up after they add it, and not before. If your server answers every change with the
  whole list, and they do things in another order than you did, something can show up early. Then a note says so.
- **Nothing is kept.** A small "Demo" label at the bottom starts it over. What visitors have stored for your site is left alone.
- **Everything in it is public**, including pictures and PDFs from the recording. Torinao lists them when it makes the demo.
  Record with sample data.

### Put the demo online

```sh
npx torinao demo workspace --pages
```

This sets up GitHub Pages. It writes `.github/workflows/torinao-demo.yml`, puts a **Try the live demo** button in your
README, and tells you the address. Nothing is online until you commit and push. From then on, every push builds your app, makes
the demo again, tries it, and puts it online only if it works.

- **Once, by hand:** on GitHub, open Settings, then Pages, and choose "GitHub Actions" as the source. With a free plan,
  Pages needs a public repository, and the demo is public in any case.
- **The recording has to be in the repository,** so read `.torinao/workspace.json` before you commit it.
- **Your app lives in a folder there,** such as `/my-project/`. The workflow tells Vite, Astro, Next.js with a `.js` or `.mjs`
  config, SvelteKit, Angular and Create React App. A router often has to know it as well, such as
  `<BrowserRouter basename={import.meta.env.BASE_URL}>`. If something is off, the demo is not put online and the job says why.
  An app with links such as `/about` written by hand works only at the top of an address: on your own domain, or on another host.
- **Values from a `.env` file** that the build needs go into the build step of the workflow. They end up in the demo, so never
  put a secret there.
- **Already a site on Pages?** A repository has only one, so `--pages` stops. Put the demo in a folder of that site, before it is
  uploaded: `npx torinao demo workspace --out site/demo --at /my-project/demo/`

**Somewhere else:** upload `demo-site` to any host for static sites, such as Netlify or Cloudflare Pages. If the demo will be in a
folder there, build for that folder first, for example `npm run build -- --base /my-project/` with Vite, and add `--at /my-project/`.
Use another address than your real app.

**The label at the bottom** can lead visitors on to you. `--pages` adds a link to your repository:

```yaml
demo:
  link: https://github.com/you/my-project
  text: Source code     # 30 characters or less
  credit: false         # leaves out "Made with Torinao"
```

It works for apps that build to plain files, as most React, Vue, Svelte and Angular apps do. See [the limits](#what-it-cannot-do-yet).

## Compare two versions by clicking

[Try one first](https://ninjax26.github.io/torinao/compare.html): add a tea called Oolong on one side, or remove Assam. The same page
is on [this pull request](https://github.com/Ninjax26/torinao-pages-test/pull/1), in its Artifacts tab.

```sh
npx torinao compare workspace --pr
```

From then on, every pull request shows the old and the new version of your app next to each other, and people can use both.
What they click or type in one also happens in the other. There is **no preview server, no test database and no login**, because
the recording answers instead of your server.

The command writes `.github/workflows/torinao-compare.yml`. Commit it together with the recording. On a pull request, GitHub then
builds both versions, puts them into one page, and a comment leads to it.

- **The page is in GitHub's new Artifacts tab,** which GitHub still calls a preview. Everyone who wants to see it turns it on once:
  profile picture, Feature preview, Pull Request Artifacts. GitHub may still change how it works.
- **Things are found by their words,** not by their place. If you renamed "Add tea" to "Save", nothing is pressed in the other
  version, and the page says what is missing there. That version is then marked as out of step until you start over.
- **Only what you recorded works,** as in a [live demo](#give-your-app-a-live-demo), and everyone who can see your pull requests can
  read what is in the recording.
- **What GitHub's page does not allow:** anything from another site, such as fonts or scripts from a CDN, videos and sound,
  frames, web workers, WebAssembly and IndexedDB, which Firebase uses for its login. A page can have up to 16 MB.
- **The page loads nothing and sends nothing,** also when you open it as a file, and each version is kept apart from what is
  around it.
- It needs an app that builds to plain files. Tried with React Router, Next.js (static export), Vue Router, SvelteKit, Astro and
  Radix components, in Chrome, Firefox and Safari's engine. Pull requests from forks are left out.

**Without GitHub,** give it the built old version. The page it makes opens in any browser and can be sent to someone:

```sh
npx torinao compare workspace --before ../old-version/dist
```

## Pages behind a server login

Many Next.js apps build a page only after their server has checked a login cookie. That cookie is never saved, so give Torinao a
**test account** and tell it how to sign in:

```yaml
login:
  page: /login
  steps:
    - type: { into: Email, text: tester@example.com }
    - type: { into: Password, text: $TEST_PASSWORD }
    - click: Sign in
    - wait: Welcome back
```

`$TEST_PASSWORD` comes from outside, so the password is not in the file: `TEST_PASSWORD=... npx torinao` here, and on GitHub a
[secret](https://docs.github.com/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions):

```yaml
      - uses: Ninjax26/torinao@v0
        env: { TEST_PASSWORD: "${{ secrets.TEST_PASSWORD }}" }
```

It signs in once, before anything is filmed, and keeps the login only in memory. Shots with saved answers skip this unless they
say `login: true`. **Only use a test account:** anyone who can push a branch to your repository can get at its password. Your app and its data have to be running, so use an account whose data does not change. Sign-in with Google
or a code by email cannot be done this way. GitHub does not give secrets to pull requests from forks, so the job fails there.

## Write the steps yourself

Add `steps` and the shot becomes a short film with a cursor, clicks and typing. Torinao keeps this one up to date
in its own README, from [these steps](shots.yml):

<!-- torinao:demo -->
<img alt="A cursor opens a new invoice, types a client and an amount, and sends it" src="docs/shots/demo.webp" width="900">
<!-- /torinao -->

Another example:

```yaml
  - name: sign-in
    page: /login
    format: webp
    zoom: true
    steps:
      - type: { into: Email, text: demo@example.com }
      - click: Sign in
      - wait: Welcome back
```

| Step | What it does |
|---|---|
| `click`, `hover`, `scroll` | Goes to words on the page, or to a CSS selector such as `#save` |
| `type` | Types `text` into the field named by `into`. Use `text: ""` to clear it. Sets colours (`#1f8a4c`), dates (`2025-01-31`) and sliders too |
| `choose` | Picks `option` in the list named by `from` |
| `upload` | Puts `file` into the field named by `into` |
| `press` | Presses a key, such as `Enter` |
| `wait` | Waits for words to appear, or for a number of milliseconds. Waiting for words is cut from the film |

It is not a screen recording. Torinao photographs each moment and draws the cursor and camera itself, so text
stays sharp and the film only changes when your app does. `webp` files are usually much smaller than `gif`.

**When a name fits more than one thing,** such as two buttons called Export, the first is used and a note says so. A thing with
exactly that name comes before one that only contains it. To be sure, give the right one a `data-testid` and use that:
`click: css=[data-testid="export"]`. With `strict: true`, for one film or at the top of `shots.yml`, such a name is a mistake, and
nothing is filmed or put online until it is clear. It cannot notice a step that goes by place, such as `:nth-of-type(2)`, so use a
`data-testid` there too.

Without saved `answers`, steps really happen in your app, so use demo data.
If your app now asks something that was not recorded, a film may use another answer from the same address, and says so. Look at the
film then, or record it again. Live demos never do this.

**For X and other places that want a video:** `npx torinao mp4 demo` turns a finished film into `demo.mp4`.

## Let GitHub do it

`init` adds this for you as `.github/workflows/torinao.yml`. On a pull request, a comment shows each picture before and
after. It also names any picture that could not be taken, and why. When it is merged, the new pictures are committed for you.

```yaml
name: Torinao
on:
  push:
    branches: [main]
  pull_request:
concurrency:
  group: torinao-${{ github.ref }}
  cancel-in-progress: true
permissions: {}

jobs:
  capture:                       # runs your app, can only read
    runs-on: ubuntu-24.04
    permissions: { contents: read }
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: actions/setup-node@v7
        with: { node-version: 22 }
      - run: npm ci              # whatever your app needs
      - uses: Ninjax26/torinao@v0

  publish:                       # can write, never runs your app
    needs: capture
    if: ${{ !cancelled() && github.actor != 'dependabot[bot]' && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository) }}
    runs-on: ubuntu-24.04
    permissions: { contents: write, pull-requests: write }
    steps:
      - uses: actions/setup-node@v7
        with: { node-version: 22 }
      - uses: Ninjax26/torinao/publish@v0
```

- **Set up before 0.7.0?** Copy the `if:` line of `publish` from above into your workflow. Without `!cancelled()`, GitHub skips the
  comment when a picture could not be taken.
- The second job checks everything the first one hands over against your `shots.yml`, and can only save
  pictures, `torinao.json` and your README.
- Pictures for comments go to a branch called `torinao-previews`. It holds the 30 newest pull requests and is
  safe to delete.
- Pull requests from forks are captured, but get no comment, because GitHub gives them no write access.
- The first run retakes every picture, since GitHub's computers draw text differently from yours. Run
  `git pull` afterwards, and let GitHub take the pictures from then on.

## What it cannot do yet

- **Pages your server makes** need the app and a [test account](#pages-behind-a-server-login) to be filmed. Saved answers alone
  are not enough.
- **Live connections** (WebSockets) are saved, and Socket.IO was tried. Messages in a format of their own are saved only
  when nothing in them looks private. Firebase sign-in was tried. Firestore was not.
- **Live demos** need an app that builds to plain files. Apps whose own server makes the pages, as many Next.js apps do, do not
  work. Links and forms that go straight to a server lead nowhere. Pictures,
  scripts and frames of other sites that you did not record are still loaded from there, and requests from a web worker are not
  answered.
- **Recording on Ubuntu 23.10 or newer** needs Google Chrome installed. Ubuntu does not let the browser Torinao downloads
  protect itself, so it does not start for `record`. Taking pictures and films works without Chrome.
- **Google sign-in** while recording may be refused by Google. Use another way to sign in, or a demo account.
- **One tab.** A page of your app that opens in a new tab is shown in the same one, and the film does not go back by itself.
  Links to other sites are not followed into a new tab.
- **Speed.** A short film takes up to half a minute, because each moment is photographed until it holds still. Several are made at
  the same time, but films that use your real server are made one after another.
- **Repository size.** Every retaken film adds up to a megabyte to your Git history.
- **Pull requests from forks** are filmed but get no comment, because GitHub gives them no write access.
- **On Windows**, `torinao record` needs [Google Chrome](https://google.com/chrome). A per-user installation works.
  Pictures, films and live demos work without Chrome.

## Privacy

**Nothing is sent to us.** There is no account, no tracking and no Torinao server. It runs on your computer, and in your own
GitHub Actions if you want that.

**Your login.** `record` opens a separate browser window with an empty profile. You sign in yourself, and Torinao
connects only after you press Enter. The window's profile, with the login in it, is deleted when you finish or cancel.

**What is saved.** Your clicks and typing go into `shots.yml`. Your server's answers go into
`.torinao/<name>.json`, so the film can be made again without your account.

For example, this is what 0.9.2 saved of an order in a sample app. The numbers keep their shape, so your app still shows
them as usual:

| On the screen | In the file |
|---|---|
| `mira@tanaka-tea.example.net` | `person1@example.com` |
| `+1 (415) 555-0142` | `+2 (222) 555-0100` |
| `6011 0009 9013 9424` | `4000 0000 0000 1018` |
| `GB29 NWBK 6016 1331 9268 19` | `GB77 0000 0000 0000 0001 02` |
| `https://leafline.test/reset/Kf83mQ2xT7` | `https://leafline.test/reset/removed-by-torinao` |

What is taken out, and what is not:

| Taken out | Kept |
|---|---|
| Passwords, tokens, API keys, login cookies, recovery codes, private keys, and passwords inside addresses such as `postgres://app:...@db` | Names, messages and other text on the pages you used |
| Email addresses, replaced with `person1@example.com` | Pictures and PDFs your app loaded, as they are |
| Phone numbers, cards, bank accounts, US social security numbers, and in India PAN, Aadhaar and UPI, replaced with others of the same length, such as `+22 22255 50100` | Postal addresses, dates of birth, short codes |
| The code in a link that resets a password or accepts an invitation | Ids such as `8c5b1a3e-1111-4222-8333-444455556666` anywhere else |
| Random-looking codes of 16 characters or more, replaced with a stand-in such as `torinao-qkzmwbtrea` | Test cards that payment services publish, such as 4242 4242 4242 4242 |

**Before you commit, read the file.** Anyone who can read your repository can read it too, and no automatic cleaning finds everything.
The safest way is to record with a demo account that holds nothing private. These get through:

- A number that nothing marks as private. Ten digits in a row may be a phone or an order, so they are only replaced next to a word
  such as `phone` or `call`.
- A login sent without a name, such as `["join", "ada", "her-password"]`. It looks like any other text.
- Some keys that only their look gives away: about 1 in 25 of the shortest ones, many that have `+` or `/` in them and fewer
  than 40 letters, and every one made only of small letters.

`redact` covers parts of a film, but the text is still in the file.

**After an update,** run `npx torinao clean`. Newer versions find more, as 0.9.2 does with phone and card numbers, and this takes it out of the recordings you
already have. A file that was pushed before stays in the Git history, so also change the passwords and keys that were in it.

**If the film shows `removed-by-torinao` or `torinao-qkzmwbtrea`** where your app had a label or an order number, it looked like
a secret. Put the right words back in `.torinao/<name>.json`, and film it again with `npx torinao`.

## Why the pictures stay the same

A retaken picture is only useful if it changes when your design does. So Torinao stops the clock at a
fixed date, moves timers and canvas animations forward by hand, makes `Math.random` repeat itself, ends CSS
animations, asks the page for reduced motion, and waits for data, fonts and images before it takes the picture.

Pictures from different systems never match exactly, because each draws text its own way. Take them on one
system. Torinao tells you when that changes. A busy computer makes no difference: 264 pictures of a page with moving parts, up to
12 at a time, were all the same as the ones taken alone.

## Settings

| Setting | For | What it does |
|---|---|---|
| `start` | all | Command that starts your app. Not needed if it is already running |
| `url` | all | Where the app answers |
| `out` | all | Folder for the pictures. Default `docs/shots` |
| `readme` | all | File to fill in. Default `README.md`; `false` turns it off |
| `date` | all | The date your app sees. Default `2025-01-15T10:00:00Z` |
| `scale` | all | Sharpness, 1 to 4. Default 2 |
| `localStorage` | all | Values set before the page loads. `{theme}` becomes light or dark |
| `tolerance` | all | Share of a picture that may differ. Default 0.0002 |
| `atOnce` | all | How many pictures are taken at the same time, 1 to 16. Default: one for each processor core, up to 4. Films on your real server are always made one at a time |
| `strict` | all, film | `true` stops when the words of a step fit more than one thing on the page. Default `false`: the first is used, with a note |
| `demo` | live demos | `link`, `text` and `credit` for [the label](#put-the-demo-online) |
| `name`, `page`, `alt` | shot | File name, path, and description for screen readers |
| `selector` | shot | Take one part of the page instead of all of it |
| `fullPage` | shot | Take the whole page, not only the first screen |
| `steps` | shot | Makes a film instead of a picture |
| `login` | all | How to [sign in](#pages-behind-a-server-login) before filming |
| `login` | both | `true` or `false`: whether this one is taken signed in |
| `answers` | both | File with saved answers, made by `torinao record` |
| `format` | film | `gif` (default) or `webp` |
| `zoom` | film | `true` moves the camera closer for each step. Makes bigger files |
| `width` | film | Width in pixels. Default 960, or the page if that is smaller |
| `themes` | both | `light`, `dark` |
| `devices` | both | `desktop`, `tablet`, `phone` |
| `viewport` | both | Your own size, such as `1600x900`, instead of `devices` |
| `hide` | both | CSS selectors to leave out |
| `redact` | both | CSS selectors to cover. The text itself is removed, so it cannot be read back. You are warned if nothing matches |

`start` runs as a command on your computer, so only use a `shots.yml` you trust. To use another file, add `--config other.yml`.
`npx torinao --help` lists every command and option.

## Questions

**Why not record my screen?** For one film that never changes, do that. Torinao is for the second time, and the
tenth: the film is made again whenever your design changes.

**Does it explore my app by itself?** No. It repeats the steps you recorded or wrote. No AI is involved, so the same app
always gives the same film.

**What if a button is renamed?** Torinao says which step could not find it and which button is nearest, such as `Did you mean "Send invoice"?`.
It does not guess for you. Change that line in `shots.yml`. Your old film stays until then, and the other pictures are still taken.

**What if a button moves into a menu?** Torinao says that it is there but hidden, and keeps your old film. Add a step that
opens the menu.

**Can visitors of a live demo reach my server or my account?** The recording answers every request your
code makes, and the browser is told not to let such requests out. Torinao takes logins out of the recording, but no automatic
cleaning finds everything, so read [Privacy](#privacy) and record with a demo account.

If Torinao saved you from retaking a screenshot, a star helps other people find it. Something missing or broken?
[Tell me here](https://github.com/Ninjax26/torinao/issues).

## Work on it

```sh
npm install
npx playwright install chromium
npm test
```

[CONTRIBUTING.md](CONTRIBUTING.md) says how the code is laid out. Found a way for a secret to get into a saved file?
Please report it [privately](SECURITY.md).

## The name

*Torinaoshi* (撮り直し) is Japanese for taking a photo again.

## License

MIT. The demo and website use the fonts Inter, Zen Kaku Gothic New and JetBrains Mono, under the SIL Open Font License.
