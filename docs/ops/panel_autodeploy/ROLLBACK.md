# Pause or undo the automatic publishing

**Do not run this if everything works.** All blocks: **[servidor]**, as root.

**Pause** (nothing is published until it is enabled again; it survives a reboot):
```sh
systemctl disable --now hosting3m-panel-deploy.timer
```
Resume with `systemctl enable --now hosting3m-panel-deploy.timer`. While paused, publish with
`/opt/h3m-deploy/panel-autodeploy.sh` (dry run) and then `--apply`.

**Undo a bad release.** Pause first, then extract the backup over the site. Files that are new in the bad release stay, but
the restored page does not use them:
```sh
D=hotelerp.hosting3m.com                                # or agroerp / sanjose
ls -1t /root/backups/panel-deploy/$D-*.tar.gz | head -5
B=$(ls -1t /root/backups/panel-deploy/$D-*.tar.gz | head -1)     # the newest: the files before the last deploy
tar -tzf "$B" > /dev/null && tar -xpzf "$B" -C /var/www/vhosts/hosting3m.com/$D/httpdocs && echo restored
```
Revert the change in `main` before resuming; the revert is published as any other change.

**Remove it:** pause. The files can stay; nothing starts them. The previous panel modes are in
`/root/backups/panel-modes-before.txt`; there is no reason to restore them, because automatic mode does not publish without a webhook.
