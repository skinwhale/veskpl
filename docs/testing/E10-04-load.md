# E10-04 — Load and capacity check

## Exercise

The production Compose definitions supplied the app, PostgreSQL and Umami and
their default memory caps. The Docker host reported 20 logical CPUs and 19.5
GiB RAM. The disposable app used Node 22.23.5, PostgreSQL 17.12 and the
production build with development runtime settings for the test credentials.
The runner spoke HTTP on a loopback port using the canonical Host and a
forwarded prefix for the form requests. Steam redirects were
answered locally and the app's provider calls used local Steam and Turnstile
fakes. A local sink received the verification mail. The maintenance worker was
excluded so it could not compete for the test mail queue.

Each scheduled signup included Steam start, callback, the signed-in page and
the e-mail POST. The mail queue drained after the signup and page phases.
A separate smoke request completed the verification link and confirmed a
verified member with a stored Steam persona. The hostile phase prepared
sessions on distinct prefixes before sending the e-mail POSTs through one
prefix. That exercised the e-mail limiter independently of the Steam limiter.

D-262 item 5 gives each of the 50,000 export fixtures a unique synthetic
SteamID64 and a confirmed e-mail. They are verified members. A read-only
PostgreSQL preflight applied the admin CSV eligibility predicate to the seed
and found 50,000 eligible rows and 50,000 distinct SteamID64s for each of two
run IDs.

## Reproduce

Use the [disposable load configuration](../../infra/ENV.md#e10-04-disposable-load-exercise)
with a fresh Compose project and a local image built from this revision. Start
the app and its dependencies with the production definition and the load
overlay. Set `signup.enabled`, `referral.enabled`, `leaderboard.public` and
`steam.profile` to `on` on the disposable database using the flag CLI. Keep
the environment file and raw timings outside the repository. Export the
runner’s `LOAD_*` variables in the shell before invoking Node.

```sh
docker compose --env-file "$LOAD_ENV_FILE" -p "$LOAD_PROJECT" \
  -f infra/compose/docker-compose.production.yml \
  -f scripts/load/docker-compose.load.yml up -d app

node scripts/load/e11-01-run.mjs scripts/load/e11-01-profile.json "$LOAD_RESULT"
```

## Measured results

Run `ab3cc238` started at 2026-12-28 17:19:47.299 UTC. All retained runner
assertions passed.
Throughput divides the scheduled count by elapsed phase time, including the
time for in-flight requests to finish. Signup p95 covers Steam start through
the e-mail response. The error rate counts unexpected responses and transport
failures.

| Phase | Scheduled | Completed/s | HTTP 200 | Error rate | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sustained signup | 12,000 | 19.98 | 12,000 | 0.00% | 523 ms |
| Signup burst | 3,000 | 49.59 | 3,000 | 0.00% | 522 ms |
| Signup with both page workloads | 2,400 | 19.92 | 2,400 | 0.00% | 530 ms |
| Referral landing alone | 24,000 | 200.01 | 24,000 | 0.00% | 2 ms |
| Leaderboard page alone | 24,000 | 200.01 | 24,000 | 0.00% | 1 ms |
| Referral landing with signups | 24,000 | 200.01 | 24,000 | 0.00% | 4 ms |
| Leaderboard page with signups | 24,000 | 200.01 | 24,000 | 0.00% | 3 ms |
| Leaderboard API | 24,000 | 200.01 | 24,000 | 0.00% | 2 ms |

The hostile prefix sent 200 attempts at 20.05/s. It received five HTTP 200
responses and 195 expected HTTP 429 responses (97.5%). All 195 retry values
matched the recorded fixed window.

The runner observed zero waiting-room turnaways. The waiting room admits
eight requests per process and queues up to 500 in arrival order. The
[admission tests](../../test/signup-admission.test.ts) exercised the queue
limit and 15-second deadline and confirmed that a turnaway returns HTTP 503
with `Retry-After: 180` before Turnstile or any write.

All 17,610 Steam sign-ins completed, including warm-up and hostile traffic.
The e-mail phases produced 15,665 distinct submitted addresses and 15,665
matching verification messages. The sink drained 15,675 messages including
warm-up. No messages remained queued.

The admin CSV streamed 5,080,336 bytes across 50,001 lines, including its
header. The leaderboard API served the seeded snapshot throughout that phase.
The standalone leaderboard API and page phases made zero subscriber queries.

Peak Docker memory use across 249 samples, including seven during the CSV
stream:

| Container | Peak | Configured limit |
| --- | ---: | ---: |
| App | 160.2 MiB | 768 MiB |
| PostgreSQL | 175.8 MiB | 512 MiB |
| Umami | 213.9 MiB | 768 MiB |
