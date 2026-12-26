# Contributing

Bug reports with a small example are the most useful thing you can send. For a larger change, please open an issue first.

```sh
npm install
npx playwright install chromium
npm test
```

The tests film real pages, so they take two to three minutes.

| File | What it does |
|---|---|
| `src/cli.ts` | The commands |
| `src/config.ts` | Reads and checks `shots.yml` |
| `src/stage.ts` | A browser page where time, randomness and animations hold still |
| `src/capture.ts`, `src/record.ts`, `src/film.ts` | Pictures, the steps of a film, and the finished film |
| `src/record-command.ts`, `src/session.ts`, `src/window.ts` | `torinao record` |
| `src/clean.ts`, `src/answers.ts` | Takes secrets out of saved answers, and plays the answers back |
| `src/report.ts`, `src/publish.ts` | The GitHub Action |

Rules that matter here:

- The same app must give the same picture. A change to `stage.ts` or `film.ts` needs a test that repeats it.
- A change to `clean.ts` needs a test that shows the secret is gone.
- The job that runs an app never gets write access. The job with write access never runs an app.
- Messages are plain sentences that say what to do next.
