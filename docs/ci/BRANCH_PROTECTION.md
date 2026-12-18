# Required CI checks: branch protection proposal

Status: **applied** (checked read-only with `gh api` on 2026-12-18). Repository settings are changed by the owner, by hand, with the steps below.

## Current state (2026-12-18)

| Ruleset | Id | Enforcement | Rules |
|---|---|---|---|
| Protect develop | 29369297 | active | restrict deletions, block force pushes, require a PR, require the five checks below (branch up to date: **off**) |
| Protect main | 29369299 | active | same, with "Require branches to be up to date before merging" **on** |
| Production Standards | 12206812 | disabled | superseded by "Protect main" |

"Agent workflow consistency" is not required, as recommended below. Effect on releases: when `develop` is behind `main`, the release PR
cannot be updated from the web ("Update branch" would push to `develop`); open a sync PR `main` → `develop` first. The commands are in
`hosting3m-workspace/projects/hosting3m-site/docs/deploy/README.md`, section 3.0.

The rest of this file is the original proposal (kept for the reasoning and the rollback).

## Why

PRs #1280, #1281 and #1282 were merged before their checks had started, so a red CI could not have stopped them. Today the repository has no classic branch protection, and the only ruleset ("Production Standards", id 12206812) is `enforcement: disabled`, targets only the default branch and requires no status checks.

## Checks to require

Workflow `CI` (`.github/workflows/ci.yml`, runs on `pull_request` to `develop` and `main`). The required name is the job `name:` value:

| Check | Required on `develop` | Required on `main` | Note |
|---|---|---|---|
| Shell checks | yes | yes | |
| v5 CRUD tests | yes | yes | |
| CFDI service tests | yes | yes | |
| core-auth tests | yes | yes | |
| Workspace build | yes | yes | |
| Agent workflow consistency | **no** | **no, see below** | Known red while agro-erp work sits unreleased in `develop` (see root `CLAUDE.md`, "Releases del sitio"). |

Decision for the owner: while "Agent workflow consistency" can be legitimately red on a `develop` to `main` release PR, it cannot be a hard requirement on `main`, or those releases need a bypass. Recommended: leave it out of the required list and keep reading it in the PR. Add it once agro-erp is released and the check is stable.

## Steps (GitHub web UI)

Settings, Rules, Rulesets, **New branch ruleset**. Create two rulesets (or edit "Production Standards" to cover both).

1. **Ruleset `Protect develop`**
   - Enforcement status: **Active**. Bypass list: empty (the owner can still switch enforcement to Evaluate in an emergency).
   - Target branches: Add target, Include by pattern, `develop`.
   - Rules to enable:
     - Restrict deletions.
     - Block force pushes.
     - Require a pull request before merging (approvals: 0, since there is a single maintainer).
     - **Require status checks to pass**: add the five checks above (pick them from the list once they have run at least once in the last week). Enable **Require branches to be up to date before merging** only if the owner accepts having to update every PR (it forces a re-run after every merge; recommended off for `develop`).
2. **Ruleset `Protect main`**: same as above with target `main` (replace the existing default-branch rule), and **do turn on** "Require branches to be up to date before merging", because `main` auto-deploys to production through the Plesk panel.
3. Do not enable "Require merge queue" (not worth it for this team size).

## Why this stops the earlier incident

With "Require status checks to pass", the **Merge** button is disabled until every required check is green, including checks that have not started yet (a pending required check blocks the merge). `gh pr merge N --merge` is refused by the server as well. Dependabot PRs (`chore(deps)`, target `develop`) go through the same gate.

## Verify after applying (read-only)

```bash
gh api repos/fjpimienta/n8n-enterprise-automation-suite/rulesets --jq '.[]|{name,enforcement}'
gh api repos/fjpimienta/n8n-enterprise-automation-suite/rules/branches/develop --jq '.[].type'
# expect: deletion, non_fast_forward, pull_request, required_status_checks
```

Then open a throwaway PR with a deliberately failing check and confirm the merge button is blocked. Close it without merging.

## Release flow impact

The release flow in the project instructions already runs `gh pr checks "$PR" --watch` before `gh pr merge`, so nothing changes for the owner. The only new effect is that the server enforces it.

## Rollback

Settings, Rules, Rulesets, open the ruleset, set **Enforcement status** to Disabled. Nothing is deleted.
