# Security

Please report problems privately: on GitHub, open the **Security** tab and choose **Report a vulnerability**. Please do not open
a public issue.

These matter most:

- A password, token, key, login cookie, phone number, card or bank account number that ends up in `.torinao/*.json`, `shots.yml` or a film
- A pull request that can make the publish job write something other than pictures, `torinao.json` and the README
- A live demo that sends a visitor's data anywhere, or holds something `torinao demo` did not list
- A side-by-side page that loads or sends anything, or in which something the server once sent runs as code
- A login left on the computer after `torinao record` has ended

`start` in `shots.yml` runs as a command by design, so only run projects you trust. The newest release gets fixes.
