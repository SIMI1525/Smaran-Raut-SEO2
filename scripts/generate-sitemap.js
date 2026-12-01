#!/usr/bin/env node
/**
 * Dynamic XML Sitemap Generator for Smaran Raut SEO Consultancy
 * Discovers all indexable canonical HTML pages, resolves accurate ISO YYYY-MM-DD
 * <lastmod> dates dynamically from Git / file modification timestamps (never hardcoded),
 * preserves valid <changefreq> and <priority> values, and writes sitemap.xml.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SITE_ROOT = path.resolve(__dirname, '..');
const BASE_URL = 'https://smaranraut.com.np';
const SITEMAP_PATH = path.join(SITE_ROOT, 'sitemap.xml');

const EXCLUDED_DIRS = new Set([
  '.git',
  '.wrangler',
  'node_modules',
  'scripts',
  'functions',
  'migrations',
  'tmp',
  'css',
  'js',
  'images',
  'data',
]);

const PILLAR_BLOG_SLUGS = new Set([
  'website-setup-and-management',
  'seo-services-explained',
  'social-media-and-online-advertising',
  'top-seo-experts-in-nepal',
  'what-is-seo',
  'how-seo-works',
]);

const LEGAL_SLUGS = new Set([
  'disclaimer',
  'editorial-policy',
  'privacy-policy',
  'terms-and-conditions',
  'cookie-policy',
]);

function walkIndexHtml(dir, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      walkIndexHtml(path.join(dir, entry.name), results);
    } else if (entry.isFile() && entry.name === 'index.html') {
      results.push(path.join(dir, entry.name));
    }
  }
  return results;
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

function getDynamicLastMod(fullPath, relPath) {
  const posixRel = relPath.replace(/\\/g, '/');

  // If the file has uncommitted local edits or is untracked, use filesystem mtime
  try {
    const statusOut = execFileSync(
      'git',
      ['-C', SITE_ROOT, 'status', '--porcelain', '--', posixRel],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();

    if (statusOut.length > 0) {
      return fs.statSync(fullPath).mtime.toISOString().slice(0, 10);
    }

    const gitDate = execFileSync(
      'git',
      ['-C', SITE_ROOT, 'log', '-1', '--format=%cs', '--', posixRel],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();

    if (isIsoDate(gitDate)) {
      return gitDate;
    }
  } catch (_) {
    // Fall back to filesystem mtime when Git metadata is unavailable
  }

  return fs.statSync(fullPath).mtime.toISOString().slice(0, 10);
}

function classifyRoute(relDir) {
  if (relDir === '') {
    return { group: 0, changefreq: 'weekly', priority: '1.0' };
  }
  if (relDir === 'services') {
    return { group: 1, changefreq: 'weekly', priority: '0.9' };
  }
  if (relDir.startsWith('services/')) {
    return { group: 2, changefreq: 'weekly', priority: '0.9' };
  }
  if (relDir === 'blog') {
    return { group: 3, changefreq: 'daily', priority: '0.8' };
  }
  if (relDir.startsWith('blog/')) {
    const slug = relDir.slice('blog/'.length);
    const priority = PILLAR_BLOG_SLUGS.has(slug) ? '0.8' : '0.7';
    return { group: 4, changefreq: 'monthly', priority };
  }
  if (relDir.startsWith('seo-expert-')) {
    return { group: 5, changefreq: 'monthly', priority: '0.8' };
  }
  if (LEGAL_SLUGS.has(relDir)) {
    return { group: 7, changefreq: 'yearly', priority: '0.3' };
  }
  return { group: 6, changefreq: 'monthly', priority: '0.6' };
}

function xmlEscape(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSitemap() {
  const htmlFiles = walkIndexHtml(SITE_ROOT);
  const entries = [];
  const seenUrls = new Set();

  for (const fullPath of htmlFiles) {
    const relPath = path.relative(SITE_ROOT, fullPath).replace(/\\/g, '/');
    const html = fs.readFileSync(fullPath, 'utf8');

    // Skip non-indexable or redirect pages
    const robotsMatch = html.match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i);
    if (robotsMatch && /noindex/i.test(robotsMatch[1])) {
      continue;
    }
    if (/<meta\s+http-equiv=["']refresh["']/i.test(html)) {
      continue;
    }

    const relDir = relPath === 'index.html' ? '' : relPath.replace(/\/index\.html$/, '');
    const expectedUrl = relDir === '' ? `${BASE_URL}/` : `${BASE_URL}/${relDir}/`;

    // Respect canonical URL if it differs and belongs to a different page
    const canonicalMatch = html.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
    if (canonicalMatch && canonicalMatch[1].trim() !== expectedUrl) {
      continue;
    }

    if (seenUrls.has(expectedUrl)) continue;
    seenUrls.add(expectedUrl);

    const lastmod = getDynamicLastMod(fullPath, relPath);
    const { group, changefreq, priority } = classifyRoute(relDir);

    entries.push({
      loc: expectedUrl,
      lastmod,
      changefreq,
      priority,
      group,
      relDir,
    });
  }

  entries.sort((a, b) => {
    if (a.group !== b.group) return a.group - b.group;
    return a.relDir.localeCompare(b.relDir);
  });

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];

  for (const item of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${xmlEscape(item.loc)}</loc>`);
    lines.push(`    <lastmod>${item.lastmod}</lastmod>`);
    lines.push(`    <changefreq>${item.changefreq}</changefreq>`);
    lines.push(`    <priority>${item.priority}</priority>`);
    lines.push('  </url>');
  }

  lines.push('</urlset>');
  lines.push('');

  fs.writeFileSync(SITEMAP_PATH, lines.join('\n'), 'utf8');
  console.log(`Generated ${SITEMAP_PATH} with ${entries.length} canonical indexable URLs.`);
}

buildSitemap();
