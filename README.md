# Still True

A standing sanity check on the external facts your project depends on.

You declare your stack. An agent works out which facts your project is relying
on, re-verifies them against live documentation on a schedule, and tells you
when one stops being true.

Not a chatbot over documentation. A chatbot answers when you think to ask, and
the dangerous case is the belief you stopped questioning months ago — a free
tier that got cut, a default that changed, a sentence that was quietly deleted
from a page with no changelog entry.

## The idea in one object

An **assumption** is a single falsifiable statement:

> Groq's free tier allows at least 1000 requests per day for `openai/gpt-oss-120b`.

It sits in one of four states, and the distinction between the last two is the
reason this exists:

| State | Meaning |
| --- | --- |
| `holding` | Evidence retrieved and it supports the statement |
| `broken` | Evidence retrieved and it contradicts the statement |
| `unverifiable` | Retrieval found nothing that speaks to it either way |
| `contested` | Two sources disagree and neither supersedes the other |

`unverifiable` is not a soft `broken`. Broken means a source now says
otherwise — you have been told. Unverifiable means the sentence that supported
your belief is gone and nothing replaced it. The belief may still be true;
there is simply no longer any reason to think so. A monitor that reports only
contradictions calls that all clear.

## Environment

These names are fixed. Nothing reads an environment variable not listed here.

| Name | Used by | Needed from |
| --- | --- | --- |
| `DATABASE_URL` | Next.js app (pooled, `neon-http`) | the start |
| `DATABASE_URL_UNPOOLED` | CLI and migrations (direct, `pg`) | the start |
| `GROQ_API_KEY` | planner and verifier model calls | the verifier milestone |
| `RESEND_API_KEY` | the weekly digest | the notification milestone |

Ingest, chunking and embedding need neither API key. The embedding model runs
in-process, so the first milestone needs nothing but a database.

## Running it

```bash
npm install
npm run db:migrate      # FIRST, before any deploy — see below
npm run st -- ingest    # fetch, chunk, embed the configured sources
npm run dev
```

### Deploying a schema change

Migrations are run by hand, and the order matters:

```bash
npm run db:migrate   # against the live database
git push             # only then
```

Vercel builds on push and serves new code within seconds. A commit that adds a
column and the query reading it takes the site down for the gap between deploy
and migration. Migrate first, every time.

## Design notes

Three choices that are load-bearing rather than incidental:

**Embeddings run locally.** A 33M-parameter model in ONNX, in-process. The
reason is not cost — it is that a hosted embedding endpoint can change its
model without notice, and when it does every stored vector came from a
different model than every new query. Retrieval quality collapses and nothing
errors. A local model is a file with a hash.

**Both searches live in Postgres.** pgvector for the vector arm, Postgres
full-text for the keyword arm, merged with reciprocal rank fusion. Assumptions
hinge on exact tokens that embeddings rank badly, so hybrid retrieval is not
optional — but at this corpus size a separate search service would be
operational weight bought for nothing.

**Every model call is recorded and replayable.** Keyed by a hash of the full
input: model id, parameters, prompt, retrieved context. Without that, a verdict
can flip on its own, and then every alert is suspect and every fix is
unfalsifiable.

## Status

Early. Ingest and chunking first; nothing verifies anything yet.

## Licence

MIT — see [LICENSE](LICENSE).

## Running it

The app is code-complete but needs three things provisioned before it does
anything. All four variables below go in `.env.local` locally and in the Vercel
project settings for the deployment.

| Variable | Where it comes from | Needed by |
| --- | --- | --- |
| `DATABASE_URL` | Neon, pooled connection string | the deployed app, and the CLI |
| `GROQ_API_KEY` | console.groq.com | the planner and the verifiers |
| `DATABASE_URL_UNPOOLED` | Neon, direct connection string | migrations and the CLI, locally |

Only the first two go in Vercel. `DATABASE_URL_UNPOOLED` is read by
`drizzle.config.ts` and the CLI, both of which run from your machine.

There is no `RESEND_API_KEY` yet: transitions are recorded and shown on the
dashboard, but nothing sends mail. Listing a key for an unbuilt sender would
suggest notifications work when they do not.

Then, once:

```bash
npm run db:migrate      # creates the tables, the vector extension and the indexes
npm run st -- ingest    # fetches, chunks and embeds the sources in config/sources.yaml
```

After that, `/start` works end to end: describe a stack, approve the proposed
statements, and the dashboard appears at `/p/<slug>`.

### The nightly run

`.github/workflows/nightly.yml` re-reads the documentation and re-verifies
every project at 21:17 UTC. It needs two repository secrets, under
Settings > Secrets and variables > Actions:

- `DATABASE_URL_UNPOOLED`
- `GROQ_API_KEY`

A change is confirmed only when two runs in a row agree, so the schedule is
what turns a first sighting into a finding. To run it by hand:

```bash
npm run st -- check          # the newest project
npm run st -- check --all    # every project
npm run st -- projects       # list them; --remove <slug> deletes one
```

### The internal accuracy metric

Not shown to users, and deliberately so — a published accuracy figure invites
the pressure that makes such a number dishonest.

```bash
npm run st -- label --assumption <id> --expect broken --note "free tier was cut"
npm run st -- eval          # replay by default, so the corpus is pinned
```

`eval` reports exact-match accuracy, a confusion matrix, per-class recall and
precision, and three numbers that matter more than the headline: false broken,
missed broken, and groundedness. They are kept apart because the errors are not
worth the same — a false alert gets the channel muted, after which real findings
are lost too, while a missed break is silent.
