# Contributing

Bug reports with a small example are the most useful thing you can send. For a larger change, please open an issue first.

```sh
npm install
npx playwright install chromium
npm test
```

The tests film real pages, so they take several minutes.

| File | What it does |
|---|---|
| `src/cli.ts` | The commands |
| `src/config.ts` | Reads and checks `shots.yml` |
| `src/stage.ts` | A browser page where time, randomness and animations hold still |
| `src/capture.ts`, `src/record.ts`, `src/film.ts` | Pictures, the steps of a film, and the finished film |
| `src/record-command.ts`, `src/session.ts`, `src/window.ts` | `torinao record` |
| `src/clean.ts`, `src/answers.ts` | Takes secrets out of saved answers, and plays the answers back |
| `src/numbers.ts` | Finds phone numbers, cards and bank accounts, and gives them stand-ins |
| `src/again.ts` | `torinao clean` |
| `src/demo.ts`, `src/demo-page.ts` | `torinao demo`, and the part of it that runs in the visitor's browser |
| `src/login.ts`, `src/sockets.ts`, `src/mp4.ts` | Signing in with a test account, live connections, and videos |
| `src/near.ts` | Finds what someone probably meant after a mistake |
| `src/report.ts`, `src/publish.ts` | The GitHub Action |
| `skills/torinao/SKILL.md` | What a coding agent is told. Change it together with the commands and steps |

Rules that matter here:

- The same app must give the same picture. A change to `stage.ts` or `film.ts` needs a test that repeats it.
- A change to `clean.ts` or `numbers.ts` needs a test that shows the secret is gone, and one that shows ordinary text is not.
- A change to `demo-page.ts` or `sockets.ts` is tested in all browsers: `npx playwright install firefox webkit`, then `TORINAO_DEMO_BROWSER=webkit node --test test/demo.test.mjs test/live.test.mjs`, and the same with `firefox`.
- The job that runs an app never gets write access. The job with write access never runs an app.
- Messages are plain sentences that say what to do next.
