# StarfallCSS

TypeScript compiler, parser, utility engine, CLI, and Vite plugin for StarfallCSS.

## Local commands

- `npm test` runs the Vitest suite (including property-based parser fuzz tests in `tests/parsers.properties.test.ts`).
- `npm run typecheck` runs `tsc --noEmit`.
- `npm run lint` runs ESLint (`eslint.config.mjs`) across TS/JS/MJS files.
- `npm run lint:css` runs Stylelint (`.stylelintrc.json`, ignoring `*.sf.css` / `*.sf`) across standard CSS files.
- `npm run format:check` checks Prettier formatting (`.prettierrc.json`, ignoring `*.sf.css` / `*.sf` and `starfall-env.d.ts`).
- `npm run format:sf:check` checks Starfall template formatting (`starfall format --check`) across all `.sf.css` / `.sf` files.
- `npm run build` builds the Vite demo (`dist/`) and the TypeScript library (`dist-lib/`).
- `npm audit --audit-level=low` checks production and dev dependencies.

## Publishing note

- Pushing a `vX.Y.Z` tag runs `publish.yml`, which also publishes the attested tarball to npm (`starfallcss`) via OIDC Trusted Publishing and reads release notes from `CHANGELOG.md`.

<!-- repo-standards:begin. Copied from WilliamSmithEdward/repo-standards, templates/agents/AGENTS-block.md. Change it there; the weekly rescan fails a copy that differs. -->
## Releases, CI and security

These rules are the same in every WilliamSmithEdward repository.

- **How a release happens here:** pushing a `vX.Y.Z` tag runs Publish, which builds the release files in CI and creates the GitHub release with them, their signed provenance and the security reports. Any other step, such as a marketplace upload, is described elsewhere in this file.
- **Starting a workflow by hand never releases anything.** Publish and every
  release report are dry runs when started with `gh workflow run` or the Run
  workflow button. They build, scan and assemble the release files exactly
  as a release would, and upload them as the `release-preview` artifact
  instead. Run one after changing anything on the release path:
  `gh workflow run <file> --ref main`, then
  `gh run download <run-id> -n release-preview`.
- **Do not create, publish, edit or delete a release or a `v*` tag** unless
  the owner asks for it. A `v*` tag cannot be moved or deleted once pushed.
- **Every change to `main` goes through a pull request** that passes CI
  passed, Security passed and Malware scan passed. No one can push to `main`
  directly or skip the checks, admins included. Push a branch, open a pull
  request, and let it merge itself: `gh pr merge --auto --squash <number>`.
- **Pins.** Actions by full commit SHA with the version as a comment. Images
  by digest, in `.github/security/<tool>/Dockerfile`. Python tools from the
  hash-locked `.github/requirements/<purpose>.txt`, compiled from the `.in`
  beside it with
  `uv pip compile <purpose>.in --universal --generate-hashes --python-version 3.12 -o <purpose>.txt`.
  Runners are named releases, never `-latest`.
- **Updates merge themselves.** Dependabot and the Update YARA rules workflow
  open pull requests that merge once the three checks pass, except a
  third-party major version, which waits for the owner. Leave them alone
  unless asked.
- **A scanner finding is fixed or accepted with a written reason** in the
  repository's accepted list. Never silence a scanner without one.
<!-- repo-standards:end -->
