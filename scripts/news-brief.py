#!/usr/bin/env python3
"""News for the tablet's Today page (GET /api/news in backend/src/web.cpp).

Runs on the HOST (systemd news-brief.timer, deploy/news-brief.*): fetches a few RSS/JSON feeds,
keeps the newest headlines per section and, when the Swiss headlines changed (at most every 2 h),
asks `claude -p` (haiku, no tools) for a 2-3 sentence German summary. Writes JSON atomically to
the dashboard data volume (NEWS_FILE, default /var/lib/docker/volumes/dashboard_dashboard-data/_data/news.json)
where the backend (user nobody) reads it. Python standard library only.

  {"updatedAt": ms, "summary": "...", "summaryAt": ms,
   "sections": [{"key": "ch", "title": "Schweiz", "items": [{"title", "url", "source", "time"}]}, ...]}
"""

import email.utils
import html
import json
import os
import re
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET

OUT = os.environ.get("NEWS_FILE", "/var/lib/docker/volumes/dashboard_dashboard-data/_data/news.json")
UA = {"User-Agent": "Mozilla/5.0 (home-dashboard news)"}
SECTIONS = [
    ("ch", "Schweiz", [("SRF", "https://www.srf.ch/news/bnf/rss/1646"),
                       ("NZZ", "https://www.nzz.ch/recent.rss"),
                       ("watson", "https://www.watson.ch/api/1.0/rss/index.xml")], 8),
    ("tech", "Tech", [("Hacker News", "hn")], 6),
    ("homelab", "Homelab", [("Home Assistant", "https://www.home-assistant.io/atom.xml")], 3),
]
ATOM = "{http://www.w3.org/2005/Atom}"


def get(url, timeout=15):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def ts(text):
    """RFC 822 (RSS) or ISO 8601 (Atom) -> unix ms, 0 if unknown."""
    if not text:
        return 0
    try:
        return int(email.utils.parsedate_to_datetime(text).timestamp() * 1000)
    except (TypeError, ValueError):
        pass
    try:
        from datetime import datetime
        return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s or ""))).strip()


def feed(source, url):
    if url == "hn":
        ids = json.loads(get("https://hacker-news.firebaseio.com/v0/topstories.json"))[:8]
        out = []
        for i in ids:
            it = json.loads(get(f"https://hacker-news.firebaseio.com/v0/item/{i}.json"))
            out.append({"title": it.get("title", ""), "url": it.get("url") or f"https://news.ycombinator.com/item?id={i}",
                        "source": source, "time": it.get("time", 0) * 1000})
        return out
    root = ET.fromstring(get(url))
    out = []
    for it in root.iter("item"):  # RSS
        out.append({"title": clean(it.findtext("title")), "url": (it.findtext("link") or "").strip(),
                    "source": source, "time": ts(it.findtext("pubDate"))})
    for it in root.iter(ATOM + "entry"):  # Atom
        link = it.find(ATOM + "link")
        out.append({"title": clean(it.findtext(ATOM + "title")), "url": link.get("href", "") if link is not None else "",
                    "source": source, "time": ts(it.findtext(ATOM + "updated") or it.findtext(ATOM + "published"))})
    return [x for x in out if x["title"] and x["url"].startswith("https://")]


def summarize(items):
    """2-3 German sentences about the Swiss headlines, or None."""
    lines = "\n".join(f"- {x['title']} ({x['source']})" for x in items[:12])
    prompt = ("Fasse diese aktuellen Schlagzeilen in 2-3 kurzen deutschen Sätzen für ein morgendliches Briefing "
              "zusammen. Nur Fakten aus den Schlagzeilen, nichts erfinden, keine Einleitung, kein Markdown.\n\n" + lines)
    try:
        r = subprocess.run(["claude", "-p", "--tools", "", "--strict-mcp-config", "--model", "haiku"], input=prompt,
                           capture_output=True, text=True, timeout=120)
        text = r.stdout.strip()
        return text[:600] if r.returncode == 0 and text else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def main():
    try:
        with open(OUT) as f:
            old = json.load(f)
    except (OSError, ValueError):
        old = {}
    sections = []
    for key, title, feeds, limit in SECTIONS:
        items = []
        for source, url in feeds:
            try:
                items += feed(source, url)
            except Exception as e:  # one broken feed must not kill the rest
                print(f"[news] {source}: {e}")
        items.sort(key=lambda x: x["time"], reverse=True)
        seen, uniq = set(), []
        for x in items:
            k = x["title"].lower()[:60]
            if k not in seen:
                seen.add(k)
                uniq.append(x)
        sections.append({"key": key, "title": title, "items": uniq[:limit]})

    now = int(time.time() * 1000)
    ch = next(s for s in sections if s["key"] == "ch")["items"]
    summary, summary_at = old.get("summary"), old.get("summaryAt", 0)
    old_titles = {x["title"] for s in old.get("sections", []) if s.get("key") == "ch" for x in s.get("items", [])}
    changed = {x["title"] for x in ch} != old_titles
    if ch and (not summary or (changed and now - summary_at > 2 * 3600_000)):
        new = summarize(ch)
        if new:
            summary, summary_at = new, now

    data = {"updatedAt": now, "summary": summary, "summaryAt": summary_at, "sections": sections}
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, ensure_ascii=False)
    os.chmod(tmp, 0o644)
    os.replace(tmp, OUT)
    print(f"[news] {sum(len(s['items']) for s in sections)} items, summary {'new' if summary_at == now else 'kept'}")


if __name__ == "__main__":
    main()
