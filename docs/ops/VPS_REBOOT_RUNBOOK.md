# Runbook: planned reboot of the VPS

**Why:** on 2026-12-21 the login banner said `*** System restart required ***` (pending kernel and library updates),
with swap at 56 %. A reboot applies them and clears swap.

**Scope:** the whole server: n8n, PostgreSQL, `jwt-service`, `cfdi-service`, `upload-file`, Jornada (`jornada-*`),
Portainer and every site served by Plesk. **Database and n8n workflows:** no change. **Repository:** no change.

**Downtime:** about 2 to 5 minutes for everything. Webhooks (WhatsApp, Chat Web, CRUD gateway) and the sites fail during
that window. Run it outside working hours.

**Not in this runbook:** `do-release-upgrade` (the banner offers Ubuntu 26.04). A release upgrade is a separate project.

Run every block on the VPS as root, **one block at a time**, and read its output before the next one.

## Part 0. Read-only checks (no downtime)

```sh
uptime
cat /var/run/reboot-required.pkgs 2>/dev/null
free -h
df -h /
apt list --upgradable 2>/dev/null | tail -n +2
```

Containers and their restart policy. Every container that must come back needs `always` or `unless-stopped`:

```sh
docker ps -a --format '{{.Names}}' | sort | while read -r c; do
  printf '%-24s %-16s %s\n' "$c" "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$c")" "$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$c")"
done | tee /root/pre-reboot-containers.txt
```

Stop here if a container that should run has policy `no` or `on-failure`: it would not come back on its own. Decide
first whether to bring it up by hand after the reboot.

Latest backups (the hourly one must be under one hour old):

```sh
ls -1t /root/backups/auto | head -4
```

## Part 1. Optional: install the pending updates (no downtime)

Only if the list from Part 0 looks routine (security and library updates). Skip it to reboot with what is already
installed.

```sh
apt-get update && apt-get -y upgrade
```

If it asks about a configuration file, keep the installed version (the default answer). Do not run `full-upgrade` or
`do-release-upgrade` here.

## Part 2. Reboot (downtime starts)

```sh
systemctl reboot
```

The SSH session closes. Wait about two minutes and connect again with `ssh vps`.

## Part 3. Verification

```sh
uptime
cat /var/run/reboot-required 2>/dev/null || echo "no restart required"
free -h
docker ps -a --format '{{.Names}}' | sort | while read -r c; do
  printf '%-24s %-16s %s\n' "$c" "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}}' "$c")" "$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$c")"
done > /root/post-reboot-containers.txt
diff /root/pre-reboot-containers.txt /root/post-reboot-containers.txt && echo "same containers and states"
```

Healthchecks need up to a minute after start: a container that shows `starting` is fine; check again before acting.
`n8n-fea-signer` must not appear (it was removed and its service is in the `fea` profile).

From your workstation:

```sh
for u in https://agroerp.hosting3m.com https://hotelerp.hosting3m.com https://hosting3m.com; do
  printf '%s %s\n' "$(curl -s -o /dev/null -w '%{http_code}' "$u")" "$u"
done
```

Then open Agro ERP and Hotel ERP, log in, and send one message to the chat to confirm n8n and `jwt-service` answer.

## If a container does not come back

Start only that service from its own compose folder, without rebuilding:

```sh
cd /var/www/vhosts/hosting3m.com/n8n.hosting3m.com/n8n-compose/infrastructure
docker compose up -d --no-build <service>
docker logs --since 5m <container> | tail -20
```

`upload-file` and Jornada have their own compose folders. Do not run `deploy.sh` or `git pull` for this.

When everything checks out, delete `/root/pre-reboot-containers.txt` and `/root/post-reboot-containers.txt`.
