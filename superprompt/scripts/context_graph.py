#!/usr/bin/env python3
"""Find the user's own notes that matter to a rough prompt.

Reads the prompt on stdin. Builds a small graph in memory each run (no index, no
network, no dependencies): nodes are note sections; edges are [[links]], markdown
links and same-file neighbours. Sections matching the prompt are scored (BM25),
then score flows along edges, so a linked note surfaces even if it shares no
words with the prompt. That is where overlooked constraints tend to be.
"""
import argparse, difflib, math, os, re, sys, time
from collections import Counter, defaultdict
from pathlib import Path

HOME = Path.home()
SKIP_DIRS = {"node_modules", "venv", "env", "dist", "build", "target", "vendor",
             "__pycache__", "site-packages", "Library", "Applications", "Pictures",
             "Movies", "Music"}
MAX_FILES, MAX_BYTES, MAX_DEPTH = 300, 200_000, 3
STOP = set("""a an and are as at be but by can do does for from get go had has have how i if im in into
is it its just kinda like make me my need not of on one or our out really so some something super that the
their them then there these they thing things this to up us use want was we what when which who will with
would you your please know dont also all any more about build help work""".split())
SECRET = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"
    r"|\b(?:sk|pk|rk|ghp|gho|github_pat|xox[abprs]|hf|fc)[-_][A-Za-z0-9_-]{16,}"
    r"|\bAKIA[0-9A-Z]{16}\b|\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+"
    r"|\b(?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}\b"  # device addresses
    r"|(?i:(?:api[_-]?key|secret|token|password)[\"']?\s*[:=]\s*[\"']?)[^\s\"',]{8,}", re.S)


def words(text):
    out = []
    for w in re.findall(r"[a-z0-9]+", text.lower().replace("'", "")):
        if len(w) < 2 or w in STOP:
            continue
        for suf in ("ing", "ers", "ed", "es", "er", "s"):
            if w.endswith(suf) and len(w) - len(suf) >= 4:
                w = w[:-len(suf)]
                break
        out.append(w)
    return out


def find_files(cwd):
    seen, found = set(), []

    def add(p, kind):
        try:
            r = p.resolve()
            if r not in seen and p.is_file() and p.stat().st_size <= MAX_BYTES:
                seen.add(r)
                found.append((p, kind))
        except OSError:
            pass

    for p in sorted((HOME / ".claude/superprompt/notes").glob("*.md")):
        add(p, "learned")
    for p in sorted((HOME / ".claude/projects").glob("*/memory/*.md")):
        if p.name != "MEMORY.md":  # only an index of the others
            add(p, "memory")
    add(HOME / ".claude/CLAUDE.md", "instructions")
    # From the home folder itself, only top-level files: never crawl the whole disk.
    depth_limit = 0 if cwd == HOME else MAX_DEPTH
    for root, dirs, files in os.walk(cwd):
        depth = len(Path(root).relative_to(cwd).parts)
        dirs[:] = [] if depth >= depth_limit else sorted(
            d for d in dirs if not d.startswith(".") and d not in SKIP_DIRS)
        for f in sorted(files):
            if f.lower().endswith((".md", ".txt")) and not f.startswith("."):
                add(Path(root) / f, "project")
        if len(found) >= MAX_FILES:
            print(f"note: stopped at {MAX_FILES} files", file=sys.stderr)
            break
    return found[:MAX_FILES]


def sections(text):
    """Split on headings, then pack paragraphs into pieces of about 900 characters."""
    for block in re.split(r"(?m)^(?=#{1,4} )", text):
        piece = ""
        for para in re.split(r"\n\s*\n", block):
            if piece and len(piece) + len(para) > 900:
                yield piece.strip()
                piece = ""
            piece += para + "\n\n"
        if piece.strip():
            yield piece.strip()


def build(cwd):
    nodes, by_file, names = [], defaultdict(list), {}
    for path, kind in find_files(cwd):
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
            age = int((time.time() - path.stat().st_mtime) / 86400)
        except OSError:
            continue
        title = path.stem
        fm = re.match(r"---\n(.*?)\n---\n", text, re.S)
        if fm:
            name = re.search(r"(?m)^name:\s*(.+)$", fm[1])
            desc = re.search(r"(?m)^description:\s*(.+)$", fm[1])
            title = name[1].strip() if name else title
            text = (desc[1].strip() + "\n\n" if desc else "") + text[fm.end():]
        names[title.lower()] = names[path.stem.lower()] = path
        for body in sections(SECRET.sub("[REDACTED]", text)):
            by_file[path].append(len(nodes))
            nodes.append(dict(path=path, kind=kind, title=title, age=age, body=body,
                              tf=Counter(words(title) * 2 + words(body))))
    edges = defaultdict(dict)
    for ids in by_file.values():
        for a, b in zip(ids, ids[1:]):
            edges[a][b] = edges[b][a] = 0.3
    for i, n in enumerate(nodes):
        links = re.findall(r"\[\[([^\]]+)\]\]", n["body"])
        links += [Path(m).stem for m in re.findall(r"\]\(([^)]+\.md)\)", n["body"])]
        for link in links:
            target = names.get(link.strip().lower())
            if target and target != n["path"]:
                j = by_file[target][0] if by_file[target] else None
                if j is not None:
                    edges[i][j] = edges[j][i] = 1.0
    return nodes, edges


def rank(prompt, related, nodes, edges):
    df = Counter(w for n in nodes for w in n["tf"])
    avg = sum(sum(n["tf"].values()) for n in nodes) / len(nodes)
    terms = {}
    own = set(words(prompt))
    # Related words were guessed by the model, so they count for less than the user's.
    for w in sorted(own) + sorted(set(words(related)) - own):
        full = 1.0 if w in own else 0.4
        if w in df:
            terms[w] = max(full, terms.get(w, 0))
        # Near spellings too: prompts are often dictated or typed fast.
        if len(w) >= 5:
            for m in difflib.get_close_matches(w, df, n=3, cutoff=0.84):
                terms.setdefault(m, 0.7 * full)
    # How much of what the user actually said does the best section cover?
    def idf_of(w):
        return math.log(1 + (len(nodes) - df[w] + 0.5) / (df[w] + 0.5))
    variants = {w: {w, *difflib.get_close_matches(w, df, n=3, cutoff=0.84)} if len(w) >= 5
                else {w} for w in own}
    whole = sum(min(idf_of(v) for v in vs) for vs in variants.values()) or 1
    coverage = max((sum(min(idf_of(v) for v in vs) for vs in variants.values()
                        if any(v in n["tf"] for v in vs)) / whole for n in nodes), default=0)
    direct, hits = {}, {}
    for i, n in enumerate(nodes):
        size, score, found = sum(n["tf"].values()), 0.0, []
        for w, weight in terms.items():
            f = n["tf"].get(w, 0)
            if f:
                score += weight * idf_of(w) * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * size / avg))
                found.append(w)
        if score:
            direct[i], hits[i] = score, found
    total, via = dict(direct), {}
    frontier = direct
    for _ in range(2):  # two hops, fading each time
        nxt = {}
        for i, s in frontier.items():
            for j, w in edges[i].items():
                gain = s * w * 0.4
                if gain > nxt.get(j, 0):
                    nxt[j] = gain
                    if j not in direct:
                        via.setdefault(j, nodes[i]["title"])
        for j, g in nxt.items():
            total[j] = total.get(j, 0) + g
        frontier = nxt
    return sorted(total.items(), key=lambda kv: -kv[1]), hits, via, coverage


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--cwd", default=os.getcwd())
    ap.add_argument("--top", type=int, default=10)
    ap.add_argument("--related", default="", help="extra search words, weighted lower")
    a = ap.parse_args()
    for stream in (sys.stdin, sys.stdout):  # Windows pipes default to a legacy code page
        stream.reconfigure(encoding="utf-8", errors="replace")
    prompt = sys.stdin.read()
    if not prompt.strip():
        sys.exit("Pass the rough prompt on stdin.")
    nodes, edges = build(Path(a.cwd).resolve())
    files = {n["path"] for n in nodes}
    print(f"Searched {len(files)} files, {len(nodes)} sections.")
    ranked, hits, via, coverage = (rank(prompt, a.related, nodes, edges) if nodes
                                   else ([], {}, {}, 0))
    print(f"Best section covers {coverage:.0%} of the prompt's wording.")
    if not ranked:
        print("No related notes found.")
    elif coverage < 0.18:
        print("WEAK MATCHES ONLY: these probably share stray words, not the topic.")
    per_file, shown = Counter(), 0
    for i, score in ranked:
        n = nodes[i]
        if per_file[n["path"]] >= 3:  # keep one long file from crowding out the rest
            continue
        per_file[n["path"]] += 1
        shown += 1
        why = "matches: " + ", ".join(hits[i][:6]) if i in hits else f"linked from: {via[i]}"
        body = n["body"] if len(n["body"]) <= 1200 else n["body"][:1200] + " [cut, open the file]"
        print(f"\n### {n['title']} | {n['kind']} | {n['age']}d old | {score:.1f} | {why}\n{n['path']}\n{body}")
        if shown >= a.top:
            break
    rest = [str(p) for p in sorted(files) if p not in per_file]
    if rest:
        print("\nOther files, not matched:\n" + "\n".join(rest[:40]))


if __name__ == "__main__":
    main()
