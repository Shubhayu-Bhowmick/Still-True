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
  .option("--concurrency <n>", "verifiers running at once", "4")
  .action(async (opts) => {
    const { check } = await import("./check");
    await check({ project: opts.project, concurrency: Number(opts.concurrency) });
  });

program.parseAsync();
