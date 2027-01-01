---
name: torinao
description: Take screenshots and short demo films of a web app and keep them up to date in its README. Use when asked for README screenshots, a product demo film, GIF or MP4 of a web app, a live demo without a server, or when pictures in a README no longer match the app after a design change. Not for phone or desktop apps, or for editing existing videos.
license: MIT
---

# Torinao

Torinao opens the user's web app in a browser, follows the steps in `shots.yml`, and saves pictures and films in
`docs/shots`. The same app gives the same picture, so a file only changes when the design does.

## Work in this order

1. No `shots.yml` yet: run `npx torinao init`. If it cannot find the app, add `--start "npm run dev"` or
   `--url http://localhost:3000`. It also adds a place in the README and a GitHub workflow. Leave the workflow out with
   `--no-action` when the user did not ask for it.
2. Add a shot to `shots.yml`. With `steps` it is a film:

   ```yaml
   shots:
     - name: invoice
       alt: Someone writes an invoice and sends it
       format: webp
       steps:
         - click: New invoice
         - type: { into: Client, text: "Kaori Studio" }
         - click: Send invoice
         - wait: Invoice sent
   ```

3. Take only that one: `npx torinao run invoice`. Look at the file in `docs/shots` before you say that it is done.
4. Put `<!-- torinao:invoice -->` and `<!-- /torinao -->` on two lines of the README, and run `npx torinao`.

## Steps

- `click`, `hover`, `scroll`: words on the page, or a CSS selector such as `#save`. Prefer the words people see.
- `type: { into: Field, text: "..." }`, `choose: { from: List, option: "..." }`, `upload: { into: Field, file: path }`,
  `press: Enter`.
- `wait: Words that appear`. End a film with one, so that the result is in it. Do not guess with a number of milliseconds.
- If a note says that a step fits several things, give the right one a `data-testid` and use `css=[data-testid="..."]`.
- Put quotes around numbers and dates: `text: "2024"`.

## When a step fails

The message names the step and what the page has instead, such as `could not find "Send" on the page. Did you mean "Send invoice"?`
Change that line and run that shot again. If the words are there but hidden, first add the step that opens the menu.
The other pictures are still saved.

Exit codes: 0 is fine, 1 means that `npx torinao check` found a picture that is out of date, 2 means that something failed.

## Leave these to the user

- `npx torinao record <name>` opens a window in which the user signs in and uses the app. It needs them and their own
  terminal, so give them the command. Suggest it when the app needs a login or paid answers.
- Steps really happen in the app. Use demo data, and ask before steps that send, buy or delete something.
- Never write a password in `shots.yml`. Use `login` with `$TEST_PASSWORD` and a test account:
  https://github.com/Ninjax26/torinao#pages-behind-a-server-login
- `.torinao/<name>.json` holds what the user's server answered. Passwords, keys, emails, phone and card numbers are replaced when
  they are recognised, but names and other text stay. Ask them to read it before it is committed.
- A recording from before 0.9.2 may still hold phone and card numbers. Run `npx torinao@latest clean`, and say what it changed.

- `npx torinao demo <name> --pages` prepares a public demo on GitHub Pages. Show the user what it lists as public, and let them
  commit and push it themselves.
- `npx torinao compare <name> --pr` sets up a page on every pull request where the old and the new version can be used next to each
  other. The recording has to be committed for it, so the same care applies.

Everything else, such as dark mode, phones, `redact`, live demos (`torinao demo`) and videos (`torinao mp4`):
https://github.com/Ninjax26/torinao
