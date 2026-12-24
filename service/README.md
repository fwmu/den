# The publishing service

Accounts, tokens and an inbox for uploads, at Cloudflare. **It isn't deployed yet.** An upload only waits here. The den changes when its keeper has proved a release again, read it, and signed the new list on their own machine.

- People log in with GitHub or Google, and can join both to one account. The provider's number says who somebody is, never an email address.
- The database has tokens and sessions only as hashes. A token expires, and can be limited to some packages.
- A name belongs to a den account, or, if it came by pull request, to a GitHub account. A name whose only release was refused is free again.
- What comes from another site, an old login or another browser is refused.

```sh
export CLOUDFLARE_TOOLS=DIR   # a folder where wrangler is installed
npm test                      # with a made-up GitHub and Google, in Cloudflare's own runtime
node test/try.js              # the same, to click through at http://localhost:8788
```

`tools/inbox.py` is the keeper's side. `rat login` and `rat publish` are the publisher's.

Before it can go live it needs an OAuth app at GitHub and one at Google with the address `https://publish.rattle.fast/login/PROVIDER/back`, a D1 database made with `schema.sql`, an R2 bucket for the inbox, and the secrets `GITHUB_SECRET`, `GOOGLE_SECRET` and `KEEPER_HASH`, which is the SHA-256 of the keeper's token. `GITHUB_ID` and `GOOGLE_ID` aren't secret. After that, `tools/inbox.py names` has to run before anybody uploads.
