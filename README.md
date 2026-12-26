# torinao

**Your UI changes. Your screenshots follow.**

*Torinaoshi* (撮り直し) is Japanese for retaking a photo. Torinao does it for your README: describe each
screenshot once, and it retakes the ones that changed.

<!-- torinao:demo -->
<img alt="A cursor types a customer's name, finds a refund and finishes the case" src="docs/shots/demo.webp" width="800">
<!-- /torinao -->

## Start

In your project's folder:

```sh
npx torinao init
```

It starts your app, finds its address and pages, checks whether dark mode looks different, and then writes
`shots.yml`, marks a place in your README, adds the GitHub Action and takes the first pictures. Nothing you
already have is overwritten.

If it cannot tell how to start your app: `npx torinao init --start "make dev"`, or `--url http://localhost:8080`
if the app is already running. `--no-action` leaves out the GitHub Action.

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

## Film a demo

Add `steps` and the shot becomes a short film with a cursor, clicks and typing:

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
| `type` | Types `text` into the field named by `into` |
| `press` | Presses a key, such as `Enter` |
| `wait` | Waits for words to appear, or for a number of milliseconds. Waiting for words is cut from the film |

It is not a screen recording. Torinao photographs each moment and draws the cursor and camera itself, so text
stays sharp and the film only changes when your app does. `webp` files are usually much smaller than `gif`.

Steps really happen in your app. Use demo data, not a live account.

## Let GitHub do it

`init` adds this for you as `.github/workflows/torinao.yml`. On a pull request, a comment shows each picture before and
after. When it is merged, the new pictures are committed for you.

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
    if: github.actor != 'dependabot[bot]' && (github.event_name == 'push' || github.event.pull_request.head.repo.full_name == github.repository)
    runs-on: ubuntu-24.04
    permissions: { contents: write, pull-requests: write }
    steps:
      - uses: actions/setup-node@v7
        with: { node-version: 22 }
      - uses: Ninjax26/torinao/publish@v0
```

- The second job checks everything the first one hands over against your `shots.yml`, and can only save
  pictures, `torinao.json` and your README.
- Pictures for comments go to a branch called `torinao-previews`. It holds the 30 newest pull requests and is
  safe to delete.
- Pull requests from forks are captured, but get no comment, because GitHub gives them no write access.
- The first run retakes every picture, since GitHub's computers draw text differently from yours. Run
  `git pull` afterwards, and let GitHub take the pictures from then on.

## Why the pictures stay the same

A retaken picture is only useful if it changes when your design does. So Torinao stops the clock at a
fixed date, moves timers and canvas animations forward by hand, makes `Math.random` repeat itself, ends CSS
animations, and waits for data, fonts and images before it takes the picture.

Pictures from different systems never match exactly, because each draws text its own way. Take them on one
system. Torinao tells you when that changes.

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
| `name`, `page`, `alt` | shot | File name, path, and description for screen readers |
| `selector` | shot | Take one part of the page instead of all of it |
| `fullPage` | shot | Take the whole page, not only the first screen |
| `steps` | shot | Makes a film instead of a picture |
| `format` | film | `gif` (default) or `webp` |
| `zoom` | film | `true` moves the camera closer for each step. Makes bigger files |
| `width` | film | Width in pixels. Default 960, or the page if that is smaller |
| `themes` | both | `light`, `dark` |
| `devices` | both | `desktop`, `tablet`, `phone` |
| `viewport` | both | Your own size, such as `1600x900`, instead of `devices` |
| `hide` | both | CSS selectors to leave out |
| `redact` | both | CSS selectors to cover. The text itself is removed, so it cannot be read back. You are warned if nothing matches |

`start` runs as a command on your computer, so only use a `shots.yml` you trust.

## Work on it

```sh
npm install
npx playwright install chromium
npm test
```

MIT
