# Change record: CI hardening for the hotel demo publishing

Date: 2026-11-28. Branch: `ci/hotel-demo-workflow-hardening`. Base: `develop` at `068f7660` (PR #1187).

## 1. Goal and context

Two follow-ups of the demo publishing work (see `2026-11-28_hotel-demo-publish.md`): (A) a documentation-only release re-ran `hotel-demo-artifact.yml` and overwrote the artifact branch for nothing; (B) the "Shell checks" job of `ci.yml` did not cover the new test and scripts. No application code, classic UI, build configuration or permission was changed. No live system was contacted.

## 2. What changed

Status of every item: applied in the repository files by this change; the trigger filter (section 5) has not run on GitHub yet.

- `.github/workflows/hotel-demo-artifact.yml`: the `paths` filter of the `push` trigger now has negation patterns. Order: each project's positive pattern, then its negations. For `dashboard`: `*.md`, `**/*.md`, `docs/**`, `database/**`; for `core-auth`, `ui-chat`, `ui-pdf-export`: `*.md` and `**/*.md`. Both the root-level and the nested markdown form are listed because it was not certain that `**/` matches zero directories. Everything else (source, `public/`, build files, `tools/demo-artifact/**`, workspace manifests, `angular.json`, `tsconfig.json`, the test, the workflow itself) still triggers. Top-level `permissions: {}`, `contents: read` in `build` and `contents: write` only in `publish` are unchanged (checked after parsing the YAML).
- `.github/workflows/ci.yml`, job "Shell checks": the existing shellcheck command (no options added) now also names `tests/deploy/test_deploy_demo.sh`, `hosting3m-workspace/tools/demo-artifact/package-demo.sh` and `hosting3m-workspace/tools/demo-artifact/leak-check.sh` (by name, no glob). A step `bash tests/deploy/test_deploy_demo.sh` was added next to the existing test steps: the test needs no build (about 2 s without `DEMO_BUILD_DIR`; the optional block that packages a real build is the only part skipped).
- `tests/deploy/test_deploy_demo.sh`: four `# shellcheck disable=SC2016` directives, each with a one-line reason, placed immediately before the four reported statements. No behaviour change.
- `projects/hotel-erp/docs/deploy/hotel-demo-publish.md` and `docs/changes/2026-11-28_hotel-demo-publish.md`: statements that became wrong were updated or marked superseded.

Left untouched on purpose: `angular.json`, application code, the classic UI, `public/sw.js`, the manifest, the packaging scripts, the site artifact workflow, README and CHANGELOG (nothing in them became incorrect).

## 3. The four shellcheck findings

Shellcheck 0.11.0, run with no options as the CI does: the four findings were all `SC2016` (info) in `tests/deploy/test_deploy_demo.sh`: single-quoted strings that contain `$uri`, `${...}` or backticks. They are intentional: the content is literal nginx text or JavaScript fixtures and must not expand. Treatment: a `disable=SC2016` directive with the reason, not a change of severity for the whole job, so the other scripts keep the strict default. The two scripts under `tools/demo-artifact/` had no findings.

## 4. Verified (local)

- Shellcheck 0.11.0 over the full new CI command (existing scripts plus the three new ones): exit 0.
- `bash tests/deploy/test_deploy_demo.sh` without a build: passes in about 2 s; with `DEMO_BUILD_DIR` pointing at a real demo build: passes. `test_deploy.sh` and `test_deploy_site.sh`: pass.
- Both workflow files parse as YAML.

## 5. Trigger checklist for `hotel-demo-artifact.yml` (expected; NOT verified)

Should trigger: any `src/**`, `public/**`, `tsconfig*.json` or `vitest.config.ts` file under the dashboard or the three shared libraries; `tools/demo-artifact/**`; the workspace `package.json`, `package-lock.json`, `angular.json`, `tsconfig.json`; `tests/deploy/test_deploy_demo.sh`; the workflow file; a push that mixes documentation and source (the source file is included).

Should NOT trigger: the root-level `README.md` or `CHANGELOG.md` of the dashboard or of a shared library; any file under `projects/hotel-erp/docs/**`; `projects/hotel-erp/database/**`; any other `*.md` under these projects; a push that touches only these. A change only in `ci.yml` does not trigger it either (not in the filter, as before).

**Not verified until a push to `main`:** GitHub's evaluation of the negation patterns. How it will be verified: the release that carries this change will trigger a run (the workflow file itself and the test file are in the filter); the first later documentation-only release must NOT trigger one. If the second does, or a source change does not, revisit the filter.

## 6. Rollback

Revert the change on `develop` and release the revert to `main`. No panel or server state is involved.

## 7. Known gaps and not verified

- The path filter semantics on GitHub (above). The "Shell checks" job running on GitHub with the new command (the local run used the same version and options; not verified in CI until the pull request runs).
- The effect on the next artifact release: the release carrying this change re-runs the demo workflow once and republishes the same content with a new source commit; the owner's manual pull and deploy in the panel decides whether the site changes.
- Pending from before: pin the CDN stylesheets with integrity hashes; dashboard tests in CI after fixing the five failing specs; 404 for missing file paths; CSP nonces; whether a deploy leaves files of a previous artifact in the document root.

## 8. Objects in the live system but not in the repo

None identified (no database, n8n or panel object is touched).

## 9. Mismatches with ARCHITECTURE.md, CLAUDE.md and schema docs

None found for this change (it adds nothing those files describe).
