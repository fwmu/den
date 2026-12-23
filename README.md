# The den

[den.rattle.fast](https://den.rattle.fast) is a registry for [Rattle](https://github.com/anthropics/rattle). Its packages are called scutes. This is where you publish one: open a pull request here. You need [rat](https://github.com/querygraph/rat), Docker and a GitHub account.

The den also has Rust crates. [Rox](https://github.com/querygraph/rox) checks those, and they aren't in this repository.

## Publish a scute

Fork this repository and clone it beside your package. Then, in your package:

```sh
rat publish --to ../den
```

rat proves the package and puts it in `pkg/` and `index/`. For a workspace, it does that for each library that the den doesn't have yet.

If the name is new, say that it's yours. In the den's folder, for a package called `shape`:

```sh
gh api user -q '{(.login): .id}' > owners/shape.json
```

That writes your login and your account's number, such as `{"alexy": 27491}`. Commit all of it, and open a pull request.

## What happens then

1. GitHub checks that the name is yours, that nothing published changes, that the version number fits the contracts, and that the package has a license. Then it proves each new release again, in a container without a network.
2. A keeper reads the pull request and merges it.
3. The keeper proves the release again, signs the den's new list and uploads it. The key isn't on GitHub, so nothing is in the den until this is done.

There is one keeper now, so this can take some days. The 72 hours that rat waits before it picks a new release begin when the keeper takes it in.

If your package uses one of the den's Rust crates, GitHub can't prove it, since those aren't here. The check says so, and the keeper proves it.

## Rules

- **Only what is proved.** Each scute is proved with the Rattle that rat uses. If yours can't be yet, open an issue.
- **A name belongs to the account that first published it.** Its owners can add others to `owners/NAME.json`. Take a name that says what the package does. A name that is very general, or that only keeps others from it, may be refused.
- **Your own work, or work that you may pass on.** The license has to allow everybody to copy, change and share it, and its text has to be in the package. If you publish somebody else's code, name them, and say what you changed.
- **A release never changes and never goes.** To keep new projects off a bad one, run `rat den yank . NAME VERSION "why"` here and open a pull request. The only exception is what the den may not hold by law, or what does harm.
- **Say what it may do.** rat lists by itself whether a package does IO, calls foreign code or assumes axioms. Don't hide it.

A proof says that the code keeps its contracts. It doesn't say that the contracts are what you want, or that a package means well. Being in the den isn't a recommendation.

If a package breaks these rules, or a name is yours by right, open an issue.

## For the keeper

```sh
tools/admit.py SHELF          # take in what was merged: prove it, and date it today
rat den sign SHELF --key KEY  # KEY is never in this repository
```

Then upload SHELF, with `den.signed` last, and commit what `admit.py` changed here.

The tools here are under the [Apache License 2.0](LICENSE). Each package has a license of its own.
