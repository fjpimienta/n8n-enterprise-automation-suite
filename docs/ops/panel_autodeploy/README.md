# Automatic publishing of hotel-erp, agro-erp and hotel-website

**Status: installed and started on the server on 2026-12-23** (owner output). The first run published the three sites in under
two minutes, with their backups. The steps below are kept for a new server.
To pause or undo it, see [ROLLBACK.md](ROLLBACK.md).

## Why

Read by the owner on 2026-12-23: the GitHub repository has no webhooks. The panel's repositories do not check GitHub by
themselves: they need a call from it, so their "automatic" mode does not start. In addition `hotelerp` was in manual mode and
`hosting3m-site-prod` (hosting3m.com, which has its own timer) was in automatic mode.

## How it works

Every 5 minutes `hosting3m-panel-deploy.timer` runs `panel-autodeploy.sh --apply` as root. If `main` did not change it ends
without output. If it changed, for each app whose files changed (shared libraries and package files count for the three;
documentation, tests, SQL and the other apps do not):

1. Backup of the document root in `/root/backups/panel-deploy`.
2. `plesk ext git --fetch` and `--deploy`: the same build action of the panel as today.
3. Check that the page and its main script exist and are new. If the site is left incomplete, the backup is extracted over it.

A commit that fails is not attempted again until `main` changes. The four panel repositories stay in **manual** mode, so that
nothing publishes twice. No webhook is created and nothing listens for calls from outside.

**Accepted consequences**

- A merge to `main` is the last human control. Database and n8n parts of a release must be finished **before** the merge.
- The build of `hotel-website` empties the site first, as today: it can be offline for about a minute.
- The check does not prove that the app works, only that a new build was published. There is no alert on failure: read the log.
- Backups are never deleted by the script. Check the folder and `df -h` from time to time.

## Install **[servidor]**, as root

Precondition: these files are in `main`. Run all steps in the same terminal, at a quiet time.

**1. Read the current modes** (changes nothing):
```sh
cd /tmp
mode() { plesk ext git --info -domain "$1" -name "$2" | grep -i 'deployment mode' | sed "s/^/$1: /"; }
modes() {
  mode hosting3m.com hosting3m-site-prod; mode hotelerp.hosting3m.com n8n-enterprise-automation-suite
  mode agroerp.hosting3m.com agroerp.git; mode sanjose.hosting3m.com hotel-website
}
modes | tee /root/backups/panel-modes-before.txt
```

**2. Set the ones in automatic mode to manual.** It prints `OK` only if nothing else in the settings changed:
```sh
rest() { plesk ext git --info -domain "$1" -name "$2" | grep -vi 'deployment mode' | sha256sum; }
manual() {
  local before; before=$(rest "$1" "$2")
  plesk ext git --update -domain "$1" -name "$2" -deployment-mode manual > /dev/null
  if [ "$before" = "$(rest "$1" "$2")" ]; then echo "$1 OK"; else echo "$1 STOP: other settings changed"; fi
}
manual hosting3m.com hosting3m-site-prod
manual agroerp.hosting3m.com agroerp.git
manual sanjose.hosting3m.com hotel-website
modes                                                   # four lines, all manual
```

**3. Download and install** (the timer is not started):
```sh
W=$(mktemp -d); cd "$W"
COMMIT=$(git ls-remote https://github.com/fjpimienta/n8n-enterprise-automation-suite.git refs/heads/main | cut -f1)
RAW=https://raw.githubusercontent.com/fjpimienta/n8n-enterprise-automation-suite/$COMMIT/docs/ops/panel_autodeploy
curl -fsSO "$RAW/panel-autodeploy.sh" && curl -fsSO "$RAW/hosting3m-panel-deploy.service" &&
  curl -fsSO "$RAW/hosting3m-panel-deploy.timer" && bash -n panel-autodeploy.sh && echo "download OK"
install -o root -g root -m 0755 panel-autodeploy.sh /opt/h3m-deploy/panel-autodeploy.sh
install -o root -g root -m 0644 hosting3m-panel-deploy.service hosting3m-panel-deploy.timer /etc/systemd/system/
systemctl daemon-reload; sha256sum /opt/h3m-deploy/panel-autodeploy.sh; cd /tmp
```

**4. Dry run.** It records the release before the current one as published, so that step 5 is a real test on the three sites:
```sh
/opt/h3m-deploy/panel-autodeploy.sh --init 411f45ea50fe1b48d62f5352645a94e431659906
/opt/h3m-deploy/panel-autodeploy.sh                     # three "would publish" lines and no "not complete"
```

**5. First real run**, through systemd. It rebuilds the three sites, up to one minute each. The first command
prints nothing until it ends; Ctrl+C only stops the waiting, not the deploy:
```sh
systemctl start hosting3m-panel-deploy.service
journalctl -u hosting3m-panel-deploy.service -n 60 --no-pager | grep -E 'backup|published|FAILED|incomplete|ERROR'
for d in hotelerp agroerp sanjose; do
  u=https://$d.hosting3m.com; js=$(curl -s "$u/?v=$(date +%s)" | grep -oE 'main-[A-Za-z0-9_-]+\.js' | head -1)
  echo "$d $js $(curl -s -o /dev/null -w '%{http_code}' "$u/$js")"
done                                                    # three lines ending in 200
```
Stop if a line says `FAILED` or does not end in 200. Open the three sites and sign in.

**6. Start the timer**, only if step 5 is right:
```sh
systemctl enable --now hosting3m-panel-deploy.timer
systemctl list-timers hosting3m-panel-deploy.timer --no-pager
```

## Read the log and retry **[servidor]**

```sh
journalctl -u hosting3m-panel-deploy.service --since today --no-pager
ls /var/lib/hosting3m-panel-deploy                      # <domain>.deployed and, after a failure, <domain>.failed
```
To retry the same commit after fixing the cause, remove that site's `.failed` file.
