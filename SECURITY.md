# Security policy

## Reporting a vulnerability

To report a security issue, [open a private vulnerability report](https://github.com/WilliamSmithEdward/StarfallCSS/security/advisories/new). Please do not file a public issue.

Include the version, the steps to reproduce it, and the impact you see. When a fix is published, an advisory is published crediting you unless you ask otherwise.

## Supported versions

Security fixes are made against `main`.

## Scope

StarfallCSS parses `.sf.css` templates, HTML/JSX/Vue/Svelte/Twig markup, and `data-sf` attributes to emit static CSS or apply browser runtime styles. The CLI (`starfall`) reads and writes files specified on the command line or in project directories. Issues in the parsers, compiler, CLI file handling, or runtime CSS generation that lead to unexpected code execution, path traversal, or denial of service are in scope.

## How the code is checked

Every pull request and push to `main` runs three required gates: **CI passed**, **Security passed** and **Malware scan passed**.

- **Code:** CodeQL (`security-extended`, JavaScript/TypeScript and GitHub Actions) and Semgrep (`p/security-audit`, `p/secrets`), uploading SARIF to GitHub code scanning.
- **Workflows:** zizmor over `.github/workflows` with online audits enabled, uploading SARIF to code scanning.
- **Dependencies:** `npm audit` over `package-lock.json` (including development tools).
- **Malware:** ClamAV (with freshclam signatures verified on every run) and YARA-X with pinned YARA Forge rules over the checkout and installed dependencies, each verified against the EICAR test file.
- **Fuzzing:** `fast-check` property-based fuzzing over the CSS, attribute, filter, compiler, and Tailwind parsers (`tests/parsers.properties.test.ts`), on parser changes and daily (`200,000` runs).
- **OpenSSF Scorecard:** Weekly and on push to `main`, publishing results to `api.scorecard.dev`.

## Accepted findings

Accepted findings live in `.github/security/semgrep-exceptions.json`, `.github/security/npm-audit-exceptions.json`, and `.github/security/malware-exceptions.json`. Each entry matches an exact finding and file content digest (or package version and advisory ID) and carries a written reason; any stale entry fails the report. There are currently no accepted findings.

## Pinning and updates

GitHub Actions are pinned to full 40-character commit SHAs, runners to `ubuntu-24.04`, Node.js to an exact release, scanner container images by digest in `.github/security/<tool>/Dockerfile`, zizmor in hash-locked `.github/requirements/zizmor.txt`, and YARA-X / YARA Forge by SHA-256 in `.github/security/yara.json`. Dependabot, `update-images.yml`, and `update-yara-rules.yml` keep pins current with a 7-day cooldown.

## Releases

Releases are triggered by pushing a `vX.Y.Z` tag to `main`, which runs `.github/workflows/publish.yml`. The workflow verifies that the tag matches `package.json`, runs tests and builds the distribution tarball once, runs both the Security workflow and the Malware scan workflow (including ClamAV and YARA-X over both the packed tarball and its unpacked contents), signs GitHub build provenance with `actions/attest`, publishes that exact tarball to npm via OIDC Trusted Publishing (`--provenance`, with no stored npm token), and creates the GitHub release attaching the tarball, the offline Sigstore bundle (`starfallcss-<version>.sigstore.json`), the security and malware reports, and the SARIF files.

Verify a downloaded release tarball online or offline with the GitHub CLI:

```bash
gh attestation verify starfallcss-<version>.tgz --owner WilliamSmithEdward
gh attestation verify starfallcss-<version>.tgz --bundle starfallcss-<version>.sigstore.json
```

The interactive demo site is deployed separately to GitHub Pages from `main` via `deploy-pages.yml`.

## Repository settings

<!-- repo-standards:begin security-settings. Copied from WilliamSmithEdward/repo-standards, templates/security/settings-block.md. Change it there; the weekly rescan fails a copy that differs. -->
- `main` accepts changes only through a pull request that passes
  **CI passed**, **Security passed** and **Malware scan passed**. The
  ruleset has no bypass, for the owner either, and refuses force-pushes and
  deleting the branch.
- A `v*` release tag cannot be moved or deleted once pushed, except by a
  repository admin.
- A workflow that uses an action not pinned to a full commit SHA fails to
  run. Workflow tokens are read-only unless a job is granted more for
  itself.
- Secret scanning with push protection, Dependabot alerts and security
  updates, and private vulnerability reporting are on.
<!-- repo-standards:end -->
