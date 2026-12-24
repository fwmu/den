#!/usr/bin/env python3
"""Take uploads from the publishing service into this checkout, for the keeper to read: inbox.py COMMAND

    pull SHELF      check and prove what waits, and put what passes here, not yet committed. The crates it uses come from SHELF
    refuse ID WHY   refuse one, also one that passed. Undo it here first: `git checkout . && git clean -fd index pkg owners`
    published SHELF tell the service what is in the den now, after it was signed and uploaded
    names           tell the service who owns the names that came by pull request

It needs DEN_KEEPER, the keeper's token, and takes DEN_SERVICE for another address. After `pull`, read what is new, commit
it, and go on with admit.py. What an upload says about itself is data from a stranger, and nothing here runs outside rat's container.
"""
import hashlib, json, os, pathlib, re, shutil, subprocess, sys, tempfile, urllib.error, urllib.request

here = pathlib.Path(__file__).resolve().parent.parent
service = os.environ.get("DEN_SERVICE", "https://publish.rattle.fast").rstrip("/")
RELEASE = {"version", "sha256", "published", "description", "license", "repository", "dependencies", "caps", "proof", "yanked"}
PROOF = {"by", "rattle", "with", "revisions", "also", "covers_code"}


class Unclear(Exception):
    """No answer about an upload, so it keeps waiting, and the others go on."""


class Stays(urllib.request.HTTPRedirectHandler):
    """The token goes to the service and nowhere else."""
    def redirect_request(self, *_):
        return None


web = urllib.request.build_opener(Stays)


def ask(path, say=None):
    if not re.match(r"https://|http://(127\.0\.0\.1|localhost):\d+$", service):
        sys.exit(f"{service} isn't https")
    request = urllib.request.Request(f"{service}/keep/v1/{path}", None if say is None else json.dumps(say).encode(),
                                     {"Authorization": "Bearer " + os.environ["DEN_KEEPER"], "User-Agent": "den-keeper"})
    try:
        with web.open(request, timeout=60) as answer:
            data = answer.read((10 << 20) + 1)
            return data if path.endswith("/archive") else json.loads(data)
    except urllib.error.HTTPError as error:
        sys.exit(f"the service answers {error.code} to {path}: {error.read(500).decode(errors='replace')}")


def rat(*words):
    done = subprocess.run([os.environ.get("RAT", "rat"), *map(str, words)], capture_output=True, text=True)
    return done.returncode == 0, (done.stdout + done.stderr).strip()


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def load(path):
    return json.loads(path.read_text()) if path.exists() else None


def order(version):
    """Where a version comes, as SemVer has it."""
    core, _, pre = version.partition("-")
    parts = [(0, int(p), "") if p.isdigit() else (1, 0, p) for p in pre.split(".")]
    return [int(n) for n in core.split(".")], not pre, parts


def place(upload, tree):
    """Put an upload in a copy of the den. The service checked these forms, and a mistake there mustn't write elsewhere."""
    name, version, release = upload["name"], upload["version"], upload["meta"]
    assert re.fullmatch(r"[a-z][a-z0-9_]{0,63}", name) and re.fullmatch(r"\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?", version)
    if not (RELEASE >= release.keys() and release["version"] == version and isinstance(release.get("proof"), dict)
            and PROOF >= release["proof"].keys() and release["proof"].get("by") == "publisher" and release.get("yanked") is None):
        return "What it says about itself has another form than rat's."
    data = ask(f"releases/{upload['id']}/archive")
    if hashlib.sha256(data).hexdigest() != release["sha256"]:
        sys.exit(f"the archive of {name} {version} changed at the service")
    index = load(tree / f"index/{name}.json") or {"name": name, "versions": []}
    if any(r["version"] == version for r in index["versions"]):
        return f"The den has a {name} {version} already."
    index["versions"] = sorted([*index["versions"], release], key=lambda r: order(r["version"]))
    write(tree / f"index/{name}.json", index)
    archive = tree / f"pkg/{name}/{version}.tar.gz"
    archive.parent.mkdir(parents=True, exist_ok=True)
    archive.write_bytes(data)

    account, handle = str(upload["account"]), upload["handle"]
    owners = load(tree / f"owners/{name}.json")
    if owners is None:
        assert re.fullmatch(r"[a-z0-9-]+", handle or ""), f"who sent {name}?"
        write(tree / f"owners/{name}.json", {handle: f"den:{account}"})
        return None
    # The service looked at this too. Here it's against what the den itself says.
    github = {o["who"] for o in upload["owners"] if o["kind"] == "github"}
    mine = f"den:{account}" in owners.values() or github & {str(v) for v in owners.values()}
    return None if mine else f"`{name}` belongs to somebody else."


def passes(upload, base, tree, shelf):
    """Why an upload can't come in, or nothing."""
    if why := place(upload, tree):
        return why
    good, said = rat("den", "check", tree, "--base", base)
    if not good:
        return said
    (tree / "rox").symlink_to(shelf / "rox")
    good, said = rat("den", "prove", tree, upload["name"], upload["version"])
    (tree / "rox").unlink()
    if not good and "isn't proved here." not in said:
        # Docker may be down, and that isn't the package's fault.
        raise Unclear(said)
    return None if good else said


def pull(shelf):
    if not (shelf / "rox").is_dir():
        sys.exit(f"{shelf} isn't the den")
    if subprocess.run(["git", "status", "--porcelain"], cwd=here, capture_output=True, text=True, check=True).stdout:
        sys.exit("commit or put away what changed here first")
    with tempfile.TemporaryDirectory() as place_:
        base, passed, stuck = pathlib.Path(place_, "0"), [], set()
        for part in ("index", "pkg", "owners"):
            shutil.copytree(here / part, base / part)
        for n, upload in enumerate(ask("releases"), 1):
            at = f"{upload['name']} {upload['version']}"
            index = load(here / f"index/{upload['name']}.json")
            if any(r["version"] == upload["version"] and r["sha256"] == upload["sha256"] for r in (index or {"versions": []})["versions"]):
                print(f"{at} is here already")
                continue
            if needs := stuck & {upload["name"], *upload["meta"].get("dependencies", {})}:
                print(f"left {at} waiting, since {', '.join(needs)} is")
                stuck.add(upload["name"])
                continue
            tree = pathlib.Path(place_, str(n))
            shutil.copytree(base, tree)
            try:
                why = passes(upload, base, tree, shelf)
            except Unclear as unclear:
                print(f"left {at} waiting: {str(unclear).splitlines()[0][:300]!r}")
                stuck.add(upload["name"])
                shutil.rmtree(tree)
                continue
            if why:
                print(f"refused {at}: {why.splitlines()[0][:200]!r}")
                ask(f"releases/{upload['id']}", {"state": "refused", "why": why[-8000:]})
                shutil.rmtree(tree)
                continue
            shutil.rmtree(base)
            base = tree
            passed.append(upload)
            print(f"passed {at} from {upload['handle']}, {upload['id']}")
        for part in ("index", "pkg", "owners"):
            shutil.copytree(base / part, here / part, dirs_exist_ok=True)
        for upload in passed:
            if upload["state"] == "waiting":
                ask(f"releases/{upload['id']}", {"state": "ready"})
    print(f"{len(passed)} to read. They're here, not committed.")


def published(shelf):
    for upload in ask("releases"):
        index = load(pathlib.Path(shelf, "index", upload["name"] + ".json")) or {"versions": []}
        if upload["state"] == "ready" and any(r["version"] == upload["version"] and r["sha256"] == upload["sha256"] for r in index["versions"]):
            ask(f"releases/{upload['id']}", {"state": "published"})
            print(f"{upload['name']} {upload['version']} is in the den")


def names():
    owners = {p.stem: [v for v in load(p).values() if type(v) is int] for p in sorted((here / "owners").glob("*.json"))}
    said = ask("names", {name: who for name, who in owners.items() if who})
    print(f"told it about {said['names']}" + (f", but these were claimed there: {', '.join(said['taken'])}" if said["taken"] else ""))


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["pull", shelf]:
            pull(pathlib.Path(shelf).resolve())
        case ["refuse", which, *why] if why:
            ask(f"releases/{which}", {"state": "refused", "why": " ".join(why)})
        case ["published", shelf]:
            published(shelf)
        case ["names"]:
            names()
        case _:
            sys.exit(__doc__)
