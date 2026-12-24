#!/usr/bin/env python3
"""Check what a pull request changes in the den, before rat checks and proves the packages.

    AUTHOR=login AUTHOR_ID=number check.py BASE NEW [RELEASES]

BASE and NEW are checkouts of the den before and after. This file has to come from BASE, since NEW can hold anything.
It writes a line `NAME VERSION` for each new release to the file RELEASES. rat itself checks archives, version numbers,
lookalike names and that nothing published changes: `rat den check NEW --base BASE`.
"""
import json, os, pathlib, re, stat, sys, time, urllib.request

NAME = r"[a-z][a-z0-9_]*"
PLACES = re.compile(rf"(index|owners)/({NAME})\.json|(pkg)/({NAME})/[0-9][0-9A-Za-z.+-]*\.tar\.gz")
LARGEST = 10 << 20
OLDEST = 30 * 86400


class No(Exception):
    pass


def files(root):
    """Every file but Git's own, with its bytes. A link could point anywhere, so there are none."""
    found = {}
    for at, folders, names in os.walk(root):
        if pathlib.Path(at) == root and ".git" in folders:
            folders.remove(".git")
        for name in folders + names:
            path = pathlib.Path(at, name)
            mode = path.lstat().st_mode
            where = path.relative_to(root).as_posix()
            if stat.S_ISDIR(mode):
                continue
            if not stat.S_ISREG(mode):
                raise No(f"{where} is a link or another odd file")
            if path.stat().st_size > LARGEST:
                raise No(f"{where} is larger than {LARGEST >> 20} MB")
            found[where] = path.read_bytes()
    return found


def table(pairs):
    out = dict(pairs)
    if len(out) != len(pairs):
        raise No("a JSON file has a key twice")
    return out


def read(tree, path, kind=dict):
    if path not in tree:
        return None
    try:
        value = json.loads(tree[path], object_pairs_hook=table)
    except ValueError as error:
        raise No(f"{path} isn't JSON: {error}")
    if not isinstance(value, kind):
        raise No(f"{path} doesn't have the right form")
    return value


def releases(tree, name):
    index = read(tree, f"index/{name}.json")
    if index is None:
        return {}
    found = index.get("versions")
    if not isinstance(found, list) or not all(isinstance(r, dict) and isinstance(r.get("version"), str) for r in found):
        raise No(f"index/{name}.json doesn't have the right form")
    return {r["version"]: r for r in found}


def account(login):
    """The number of a GitHub account. A login can go to somebody else, and a number can't."""
    ask = urllib.request.Request(f"https://api.github.com/users/{login}", headers={"User-Agent": "den-check"})
    if os.environ.get("GITHUB_TOKEN"):
        ask.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
    with urllib.request.urlopen(ask, timeout=20) as answer:
        return json.load(answer)["id"]


def check(old, new, login, number, now, account=account):
    """The new releases, as pairs of name and version."""
    changed = sorted(p for p in old.keys() | new.keys() if old.get(p) != new.get(p))
    places = {p: PLACES.fullmatch(p) for p in changed}
    if not any(p.split("/")[0] in ("index", "owners", "pkg") for p in changed):
        print("This changes no package. A keeper has to read it.")
        return []
    if odd := [p for p, m in places.items() if not m]:
        raise No(f"a pull request with a package changes only index/, owners/ and pkg/, and this changes {', '.join(odd[:5])}")
    if gone := [p for p in changed if p not in new]:
        raise No(f"nothing leaves the den, and this removes {', '.join(gone[:5])}")

    added = []
    for name in sorted({m[2] or m[4] for m in places.values()}):
        was, will = read(old, f"owners/{name}.json"), read(new, f"owners/{name}.json")
        example = f'owners/{name}.json has to hold the accounts that may publish it, such as {json.dumps({login: number})}'
        # `den:N` is an account of the den's own, and only the keeper writes that.
        apart = {k for k, v in (was or {}).items() if type(v) is str}
        if was and apart == was.keys():
            raise No(f"`{name}` belongs to {', '.join(was)} at publish.rattle.fast. Its releases come with `rat publish`.")
        if {k: (will or {}).get(k) for k in apart} != {k: was[k] for k in apart}:
            raise No(f"only the keeper can change {', '.join(apart)} in owners/{name}.json")
        if not will or not all(re.fullmatch(r"[A-Za-z0-9-]+", k) and (k in apart or type(v) is int) for k, v in will.items()):
            raise No(example)
        if number not in (was or will).values():
            raise No(f"`{name}` belongs to {', '.join(was)}, and not to {login}" if was else example)
        for who, said in will.items():
            if (was or {}).get(who) != said and said != (number if who == login else account(who)):
                raise No(f"in owners/{name}.json, {said} isn't the number of {who}")

        before, after = releases(old, name), releases(new, name)
        if not after:
            raise No(f"there is no index/{name}.json")
        for version, release in after.items():
            at = f"{name} {version}"
            if version in before:
                if {**before[version], "yanked": None} != {**release, "yanked": None}:
                    raise No(f"{at} is published, and only a yank can still change it")
                continue
            proof = release.get("proof")
            if not isinstance(proof, dict):
                raise No(f"{at} has no proof. This den takes only what is proved.")
            if proof.get("by") != "publisher":
                raise No(f"{at} says that the den proved it. Only the keeper can say that.")
            if release.get("yanked") is not None:
                raise No(f"{at} is new and yanked")
            when = release.get("published")
            if type(when) is not int or not now - OLDEST < when < now + 600:
                raise No(f"{at} has a date that can't be right. Run `rat publish` again.")
            if f"pkg/{name}/{version}.tar.gz" not in new:
                raise No(f"the archive of {at} is missing")
            added.append((name, version))
        for path, m in places.items():
            if m[4] == name and path in old:
                raise No(f"{path} is published, and never changes")
            if m[4] == name and (name, path.split("/")[2][: -len(".tar.gz")]) not in added:
                raise No(f"no index names {path}")
    return added


def main():
    base, new = (pathlib.Path(p).resolve() for p in sys.argv[1:3])
    try:
        added = check(files(base), files(new), os.environ["AUTHOR"], int(os.environ["AUTHOR_ID"]), int(time.time()))
    except No as no:
        sys.exit(f"No: {no}")
    if len(sys.argv) > 3:
        pathlib.Path(sys.argv[3]).write_text("".join(f"{n} {v}\n" for n, v in added))
    print("New: " + (", ".join(f"{n} {v}" for n, v in added) or "no release"))


if __name__ == "__main__":
    main()
