import { Command } from "commander";

const program = new Command();
program.name("st").description("Still True — a standing sanity check on what your project assumes");

program
  .command("ingest")
  .description("Fetch, chunk and embed the configured sources")
  .option("--force", "re-chunk even when the page has not changed", false)
  .option("--concurrency <n>", "sources fetched at once", "3")
  .action(async (opts) => {
    const { ingest } = await import("./ingest");
    await ingest({ force: opts.force, concurrency: Number(opts.concurrency) });
  });

program
  .command("check")
  .description("Re-verify every approved assumption and record what changed")
  .option("--project <slug>", "project slug; defaults to the newest")
  .option("--all", "check every project, oldest first", false)
  .option("--concurrency <n>", "verifiers running at once", "1")
  .action(async (opts) => {
    const { check } = await import("./check");
    await check({ project: opts.project, all: opts.all, concurrency: Number(opts.concurrency) });
  });

program
  .command("projects")
  .description("List projects, or remove one")
  .option("--remove <slug>", "delete this project and everything recorded for it")
  .action(async (opts) => {
    const { projects } = await import("./projects");
    await projects({ remove: opts.remove });
  });

program
  .command("eval")
  .description("Score the verifier against labelled examples (internal metric)")
  .option("--live", "run against live sources instead of replay fixtures", false)
  .action(async (opts) => {
    const { evaluate } = await import("./eval");
    await evaluate({ live: opts.live });
  });

program
  .command("label")
  .description("Record what a verdict should have been")
  .requiredOption("--assumption <id>", "assumption id")
  .requiredOption("--expect <status>", "holding | broken | unverifiable | contested")
  .option("--fixture <id>", "replay fixture pinning the corpus state")
  .option("--note <text>", "why this is the right answer")
  .option("--source <kind>", "curated | user_correction | retrospective", "curated")
  .action(async (opts) => {
    const { label } = await import("./label");
    await label(opts);
  });

program
  .command("doctor")
  .description("Check the database is shaped the way the code assumes")
  .action(async () => {
    const { doctor } = await import("./doctor");
    await doctor();
  });

program
  .command("inspect")
  .description("Show what one source produced at each ingest stage")
  .argument("<key>", "source key from config/sources.yaml")
  .action(async (key: string) => {
    const { inspect } = await import("./inspect");
    await inspect(key);
  });

program
  .command("ask")
  .description("Run one retrieval and show what comes back")
  .argument("<query>", "the statement to retrieve evidence for")
  .option("--limit <n>", "how many chunks", "8")
  .option("--component <name>", "restrict to one component's sources")
  .action(async (query: string, opts) => {
    const { ask } = await import("./ask");
    await ask(query, { limit: Number(opts.limit), component: opts.component });
  });

program.parseAsync();
