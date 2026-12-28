# Export and launch freeze runbook

Status: authoritative for the freeze, the final export, the hand-over and what happens to the pre-launch site afterwards. Ticket E6-03. Founder answers: PL-OQ-09, PL-OQ-15 (2026-12-20, completed 2026-12-28). File formats: [`../data/export-contract.md`](../data/export-contract.md).

The founder runs this. No export file, member data or secret is ever put in the repository, a pull request, a ticket or a chat.

## The rule

The freeze is `launch.at` minus 24 hours. The server enforces it by its clock (`getFreezeAt()` in `src/server/settings/index.ts`), not only by a switch. **Nothing confirmed from that moment on counts.**

| From the freeze on | |
|---|---|
| Closed | The e-mail step and the resend; a confirmation link not used yet, a member's or a partner's; joining with a Steam account that has no member; verification reminders; the limited-account re-check |
| Still works | Signing in as an existing member, `/me`, leaving, unsubscribing, data requests, a link already used (it still answers as success) |
| While `launch.at` is empty | Nothing is frozen, and the final export refuses to run |

Giveaway 1 entries close at the same moment (E4-09 item 11). Leave `giveaway.open` on: the date closes entries, and the draw needs the flag.

## The commands

Every command runs on the production host, in the root of its checkout, inside the release image. The image does not contain `scripts/` or `src/server/export/`, so the command mounts both read-only from the checkout. **The checkout must be at the release that is running.** This prints `same` when it is:

```sh
sudo velskins-run sh -c 'image=$(docker inspect --format "{{.Config.Image}}" velskins-prelaunch-production-maintenance-1); [ "${image##*:}" = "$(git rev-parse HEAD)" ] && echo same || echo DIFFERENT'
```

Stop if it prints `DIFFERENT`.

This is the **job command**. The steps below give only its last line:

```sh
sudo velskins-run sh -c 'image=$(docker inspect --format "{{.Config.Image}}" velskins-prelaunch-production-maintenance-1) && \
  VELSKINS_IMAGE=$image VELSKINS_RELEASE=${image##*:} MAINTENANCE_MEM_LIMIT=512m \
  docker compose -f infra/compose/docker-compose.production.yml run --rm --no-deps -T \
  -v "$PWD/scripts:/app/scripts:ro" -v "$PWD/src/server/export:/app/src/server/export:ro" \
  -v /srv/velskins-export:/export \
  maintenance node <last line>'
```

The export directory on the host, made once. The container's user has ID 1000:

```sh
sudo install -d -m 0700 -o 1000 -g 1000 /srv/velskins-export
```

## Timeline

`L` is `launch.at`; the freeze is `L − 24 h`.

### 1. At least 8 days before launch: set the time

1. Set `launch.at` in `config/campaign.json` and deploy. From 7 days before the freeze, every confirmation e-mail names the deadline, so the setting must be live before then.
2. Do not change `launch.at` after the freeze. If the launch moves, sign-ups reopen until the new freeze: throw away any export already made and start again from this step.

### 2. In the week before the freeze: rehearse on the server

1. Run the rehearsal export. Last line: `./scripts/export-prelaunch.ts --output=/export/rehearsal --rehearsal`
2. Check that it prints the five counts, then delete the files, which hold real people's data: `sudo rm -r /srv/velskins-export/rehearsal`
3. The owner of the main platform rehearses its import with made-up files and records the result there. It is not run from here.
4. Check the e-mail providers' daily limits against the number of unconfirmed addresses. A reminder that waits for the next day's allowance arrives after the freeze.

### 3. The day before the freeze (between `L − 48 h` and `L − 24 h`): the last reminder

1. Last line: `./scripts/send-final-reminder.ts --actor=<name>`
2. It prints how many addresses it read and queued. Outside those 24 hours it refuses to run. Running it twice sends nobody a second one.

Run it early in the window, so people have time to act and the queue has time to empty.

### 4. At the freeze (`L − 24 h`)

1. Switch both flags off. Last lines, one at a time:
   - `./src/server/flags/cli.ts set signup.enabled off --actor <name>`
   - `./src/server/flags/cli.ts set referral.enabled off --actor <name>`
2. Open the landing page in a private window. Above the Steam button it says that the waitlist has closed for launch.
3. Send no weekly update between the freeze and the launch (`email.broadcast` off). The launch announcement needs `email.broadcast` on again (E7-04).

### 5. The final export

1. Last line: `./scripts/export-prelaunch.ts --output=/export/final`
2. It refuses, names every reason and leaves no files if the freeze has not passed, if either flag is on, or if the data holds a member or a referral made after the freeze. **Never work around a refusal.** A late member or referral means that the freeze failed: stop and find out why.
3. It checks every line of all five files, prints the counts and ends with `Final export: the freeze held.` Write down the counts.
4. Check the two contract files again with the marketplace's own rules. Last line: `./scripts/validate-export.ts /export/final`. It must end with `Export valid.`
5. Print the hashes and write them down:

   ```sh
   sudo sh -c 'cd /srv/velskins-export/final && sha256sum *.jsonl'
   ```

### 6. Hand over

People can still leave or ask for deletion after the freeze, so the files can go out of date. **Just before the import**, repeat step 5 with `--output=/export/final-2`. If the hashes differ, use the newer files. In both cases delete the older directory.

1. Give the files to your SSH user, so that you can download them: `sudo chown -R "$USER" /srv/velskins-export`
2. On your own computer, download them over SSH: `scp -r <ssh name of the server>:/srv/velskins-export/final-2 .`
3. Compare the hashes on your computer with the ones you wrote down. In PowerShell: `Get-FileHash final-2\*.jsonl`
4. Upload `partners.jsonl`, then `attributions.jsonl`, on the marketplace's owner-only import page. The files never go through e-mail, chat, Telegram or cloud storage.
5. `members.jsonl`, `partner-statuses.jsonl` and `referrals.jsonl` wait until the marketplace's import supports them. They are not kept in the meantime: export them again when it does, from the database, which is not deleted before then.
6. Compare the marketplace's import result with the counts.
7. Once the import is checked, delete every copy: the folder on your computer (empty the recycle bin too), and on the server `sudo rm -r /srv/velskins-export`.

If someone asks for deletion after the import, their data must be deleted on the marketplace as well.

### 7. Launch: the site moves, read-only, to its subdomain

- **Subdomain: not chosen yet** (PL-OQ-15 (b)). Write the name here before launch.
- The marketplace takes `velskins.com`. The DNS, certificate and settings steps belong to `runbook.md` (E10-06).
- `signup.enabled` and `referral.enabled` stay off. The rules, the draws and the leaderboard stay readable.
- Steam sign-in is tied to the site's address, so test it on the subdomain before the switch.
- **E-mails already sent link to `velskins.com`.** The marketplace must forward these paths to the subdomain, with their query strings, for as long as the pre-launch site lives: `/unsubscribe`, `/api/unsubscribe` (mail programs send a `POST` there, so the forward must keep the method: status `307` or `308`), `/me`, `/verify`, `/dsr`, `/giveaway/award`, `/giveaway/rules`, `/partners` and `/partners/apply`.

### 8. Afterwards: delete the pre-launch database

Delete it only when **all** of these hold (PL-OQ-15 (d)). Write the date next to each:

- [ ] The prize hold has ended.
- [ ] The import has been checked.
- [ ] Everything for the giveaways and the referral competition is complete and confirmed.
- [ ] All data the marketplace needs has been exported and imported, including the three files that wait in step 6.

Then delete the database **and its backups**: the database volume on the host, the backup repository and the erasure-ledger copies in the backup storage. This cannot be undone. The founder gives the go-ahead for it separately, at that time.

## Rehearsal record

### 2026-12-28, made-up data, on the development machine

The release image was built from this ticket's branch. The production Compose file ran it against its own new database, with the job command's mounts and a `launch.at` set for each step. The data: 2,956 made-up members (2,506 verified), 1,265 referrals and 6 partners. Not rehearsed here: `velskins-run`, the SSH download, the marketplace's import, the move to the subdomain and the deletion.

| Step | Result |
|---|---|
| Last reminder, 36 h before the freeze | Refused: too early |
| Last reminder, 12 h before the freeze | 300 read, 300 queued; run again: 0 and 0 |
| Last reminder, after the freeze | Refused: the freeze has passed |
| Rehearsal export before the freeze | Five files written |
| Final export before the freeze | Refused; no files left |
| Final export after the freeze, flags on | Refused, naming `signup.enabled` and `referral.enabled`; no files left |
| Final export after the freeze, flags off | `Final export: the freeze held.` All five files valid, `0700` directory, `0600` files |
| `validate-export.ts` | `partners.jsonl` 103 lines, `attributions.jsonl` 1,215 lines, 0 invalid: `Export valid.` |
| The same export again | Every hash identical |
| With a member confirmed after the freeze | Refused: `1 member(s) joined or confirmed after the freeze.` |
| After one member left | `members.jsonl` one line shorter with a new hash; the other four files unchanged |

| File | Lines | SHA-256 |
|---|---|---|
| `partners.jsonl` | 103 | `4586c69420d7f8303ff77b85abc5b1735bf86f340845f76f175816ec76a84e65` |
| `attributions.jsonl` | 1,215 | `8dd51ec8b7252f29895e26f5ddc711efc9bccd245e77ea52c12d6a2faca4c7c2` |
| `members.jsonl` | 2,900 | `e7b1c6beebefe21e9af07382ced0e454bf9665bbabb311c8df2e57ef9663cac5` |
| `partner-statuses.jsonl` | 6 | `5b4b65f1b97621d7b77095505689450d8b97cdf452c3887d8ca9d11ea224f94f` |
| `referrals.jsonl` | 1,265 | `6acbff79103d8bf6d1e40860a24ca3189f98e9e71749304c419ce90d757d0fa1` |

**Found and fixed:** the first run failed, because the freeze check used TypeScript syntax that the image's Node cannot run. `test/export-freeze.test.ts` now runs the export under plain Node, as the server does.

### Main platform's import, rehearsed by its owner

Not done yet. Record the date and the result here (timeline step 2.3).

### On the server, before the freeze

Not done yet. Record the date and the five counts here (timeline step 2.1), and that the files were deleted.
