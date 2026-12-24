#!/usr/bin/env python3
import json, os, pathlib, tempfile, unittest
from check import No, check, files

NOW, ME, YOU = 1_800_000_000, ("me", 1), ("you", 2)


def release(version, **more):
    return {"version": version, "sha256": "x", "published": NOW - 60, "proof": {"by": "publisher"}, "yanked": None, **more}


def den(owners, *versions):
    tree = {"README.md": b"x", "index/shape.json": json.dumps({"name": "shape", "versions": list(versions)}).encode()}
    tree["owners/shape.json"] = json.dumps(owners).encode()
    return tree | {f"pkg/shape/{r['version']}.tar.gz": b"x" for r in versions}


NONE, ONE = {"README.md": b"x"}, den({"me": 1}, release("1.0.0"))


class Test(unittest.TestCase):
    def ok(self, old, new, who=ME):
        return check(old, new, *who, NOW, account=lambda login: {"me": 1, "you": 2}[login])

    def no(self, why, old, new, who=ME):
        with self.assertRaisesRegex(No, why):
            self.ok(old, new, who)

    def test_good(self):
        self.assertEqual(self.ok(NONE, ONE), [("shape", "1.0.0")])
        self.assertEqual(self.ok(ONE, den({"me": 1}, release("1.0.0"), release("1.1.0"))), [("shape", "1.1.0")])
        self.assertEqual(self.ok(ONE, den({"me": 1}, release("1.0.0", yanked="wrong"))), [])
        self.assertEqual(self.ok(ONE, den({"me": 1, "you": 2}, release("1.0.0"))), [])
        self.assertEqual(self.ok(ONE, ONE | {"README.md": b"y"}), [])

    def test_owners(self):
        two = den({"me": 1}, release("1.0.0"), release("1.1.0"))
        self.no("belongs to me, and not to you", ONE, two, YOU)
        self.no("belongs to me", ONE, two | {"owners/shape.json": b'{"you": 2}'}, YOU)
        self.no("belongs to me", ONE, den({"me": 1}, release("1.0.0", yanked="ha")), YOU)
        # Somebody who took the login of an owner has another number.
        self.no("belongs to me", ONE, two, ("me", 3))
        # And an owner who took another login is still the owner.
        self.ok(ONE, two, ("renamed", 1))
        self.no("isn't the number of you", ONE, den({"me": 1, "you": 7}, release("1.0.0")))
        self.no("has to hold", NONE, den({"you": 2}, release("1.0.0")))
        self.no("has to hold", NONE, den({}, release("1.0.0")))
        self.no("has to hold", NONE, den({"me": True}, release("1.0.0")))

    def test_accounts_of_the_den(self):
        old = den({"ann": "den:5"}, release("1.0.0"))
        for owners in ({"me": 1}, {"ann": "den:5", "me": 1}, {"ann": "den:1"}):
            self.no("belongs to ann at", old, den(owners, release("1.0.0"), release("1.1.0")))
        self.no("has to hold", NONE, den({"me": "den:1"}, release("1.0.0")))
        both = den({"ann": "den:5", "me": 1}, release("1.0.0"))
        self.ok(both, den({"ann": "den:5", "me": 1}, release("1.0.0"), release("1.1.0")))
        self.no("belongs to ann, me", both, den({"ann": "den:5", "me": 1}, release("1.0.0"), release("1.1.0")), YOU)
        for owners in ({"me": 1}, {"ann": "den:6", "me": 1}, {"ann": 1, "me": 1}):
            self.no("only the keeper can change ann", both, den(owners, release("1.0.0")))

    def test_claims(self):
        self.no("Only the keeper", NONE, den({"me": 1}, release("1.0.0", proof={"by": "den"})))
        self.no("only what is proved", NONE, den({"me": 1}, release("1.0.0", proof=None)))
        self.no("only a yank", ONE, den({"me": 1}, release("1.0.0", proof={"by": "den"})))
        self.no("only a yank", ONE, den({"me": 1}, release("1.0.0", published=5)))
        for when in (NOW - 40 * 86400, NOW + 86400, None, True, "x"):
            self.no("a date", NONE, den({"me": 1}, release("1.0.0", published=when)))

    def test_files(self):
        self.no("this changes README.md", NONE, ONE | {"README.md": b"y"})
        self.no("this changes", NONE, ONE | {".github/workflows/x.yml": b""})
        self.no("this changes", NONE, ONE | {"index/../x.json": b"{}"})
        self.no("removes", ONE, {k: v for k, v in ONE.items() if "pkg" not in k})
        self.no("never changes", ONE, ONE | {"pkg/shape/1.0.0.tar.gz": b"y"})
        self.no("no index names", ONE, ONE | {"pkg/shape/2.0.0.tar.gz": b"y"})
        self.no("is missing", NONE, {k: v for k, v in ONE.items() if "pkg" not in k})
        self.no("isn't JSON", NONE, ONE | {"index/shape.json": b"{"})
        self.no("a key twice", ONE, ONE | {"owners/shape.json": b'{"me": 1, "me": 1}'})

    def test_links(self):
        with tempfile.TemporaryDirectory() as at:
            os.symlink("/etc/hosts", pathlib.Path(at, "x"))
            with self.assertRaisesRegex(No, "a link"):
                files(pathlib.Path(at))


if __name__ == "__main__":
    unittest.main()
