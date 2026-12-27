import fs from 'node:fs';

let cachedVersion: string | null = null;

/**
 * Reads the installed StarfallCSS package version from `package.json` once and caches it,
 * keeping CLI `--version`, SARIF reports, and LSP `serverInfo.version` in sync automatically.
 */
export function getStarfallPackageVersion(): string {
  if (cachedVersion !== null) return cachedVersion;
  try {
    const pkgUrl = new URL('../../package.json', import.meta.url);
    const parsed = JSON.parse(fs.readFileSync(pkgUrl, 'utf8')) as { version?: string };
    if (typeof parsed.version === 'string' && parsed.version.trim()) {
      cachedVersion = parsed.version.trim();
      return cachedVersion;
    }
  } catch {
    // Fallback if package.json is unavailable
  }
  cachedVersion = '1.8.2';
  return cachedVersion;
}
