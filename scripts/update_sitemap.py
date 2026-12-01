"""Dynamic XML Sitemap Generator for Smaran Raut SEO Consultancy."""

from datetime import datetime, timezone
import os
import re
import subprocess
from xml.sax.saxutils import escape

SITE_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BASE_URL = "https://smaranraut.com.np"
SITEMAP_PATH = os.path.join(SITE_ROOT, "sitemap.xml")

EXCLUDED_DIRS = {
    ".git",
    ".wrangler",
    "node_modules",
    "scripts",
    "functions",
    "migrations",
    "tmp",
    "css",
    "js",
    "images",
    "data",
}

PILLAR_BLOG_SLUGS = {
    "website-setup-and-management",
    "seo-services-explained",
    "social-media-and-online-advertising",
    "top-seo-experts-in-nepal",
    "what-is-seo",
    "how-seo-works",
}

LEGAL_SLUGS = {
    "disclaimer",
    "editorial-policy",
    "privacy-policy",
    "terms-and-conditions",
    "cookie-policy",
}


def get_dynamic_lastmod(full_path: str, rel_path: str) -> str:
    posix_rel = rel_path.replace("\\", "/")
    try:
        status = subprocess.check_output(
            ["git", "-C", SITE_ROOT, "status", "--porcelain", "--", posix_rel],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        if not status:
            git_date = subprocess.check_output(
                ["git", "-C", SITE_ROOT, "log", "-1", "--format=%cs", "--", posix_rel],
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", git_date):
                return git_date
    except Exception:
        pass
    mtime = os.path.getmtime(full_path)
    return datetime.fromtimestamp(mtime, tz=timezone.utc).strftime("%Y-%m-%d")


def classify_route(rel_dir: str) -> tuple[int, str, str]:
    if rel_dir == "":
        return (0, "weekly", "1.0")
    if rel_dir == "services":
        return (1, "weekly", "0.9")
    if rel_dir.startswith("services/"):
        return (2, "weekly", "0.9")
    if rel_dir == "blog":
        return (3, "daily", "0.8")
    if rel_dir.startswith("blog/"):
        slug = rel_dir[len("blog/") :]
        return (4, "monthly", "0.8" if slug in PILLAR_BLOG_SLUGS else "0.7")
    if rel_dir.startswith("seo-expert-"):
        return (5, "monthly", "0.8")
    if rel_dir in LEGAL_SLUGS:
        return (7, "yearly", "0.3")
    return (6, "monthly", "0.6")


def build_sitemap() -> None:
    entries = []
    seen = set()

    for root, dirs, files in os.walk(SITE_ROOT):
        dirs[:] = [d for d in dirs if d not in EXCLUDED_DIRS]
        if "index.html" not in files:
            continue

        full_path = os.path.join(root, "index.html")
        rel_path = os.path.relpath(full_path, SITE_ROOT).replace("\\", "/")
        with open(full_path, "r", encoding="utf-8") as f:
            html = f.read()

        robots_match = re.search(
            r'<meta\s+name=["\']robots["\']\s+content=["\']([^"\']+)["\']', html, re.I
        )
        if robots_match and "noindex" in robots_match.group(1).lower():
            continue
        if re.search(r'<meta\s+http-equiv=["\']refresh["\']', html, re.I):
            continue

        rel_dir = "" if rel_path == "index.html" else rel_path[: -len("/index.html")]
        expected_url = f"{BASE_URL}/" if rel_dir == "" else f"{BASE_URL}/{rel_dir}/"

        canonical_match = re.search(
            r'<link\s+rel=["\']canonical["\']\s+href=["\']([^"\']+)["\']', html, re.I
        )
        if canonical_match and canonical_match.group(1).strip() != expected_url:
            continue

        if expected_url in seen:
            continue
        seen.add(expected_url)

        lastmod = get_dynamic_lastmod(full_path, rel_path)
        group, changefreq, priority = classify_route(rel_dir)
        entries.append((group, rel_dir, expected_url, lastmod, changefreq, priority))

    entries.sort(key=lambda item: (item[0], item[1]))

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for _, _, loc, lastmod, changefreq, priority in entries:
        lines.extend(
            [
                "  <url>",
                f"    <loc>{escape(loc)}</loc>",
                f"    <lastmod>{lastmod}</lastmod>",
                f"    <changefreq>{changefreq}</changefreq>",
                f"    <priority>{priority}</priority>",
                "  </url>",
            ]
        )
    lines.append("</urlset>")

    with open(SITEMAP_PATH, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")

    print(f"Generated {SITEMAP_PATH} with {len(entries)} canonical indexable URLs.")


if __name__ == "__main__":
    build_sitemap()
