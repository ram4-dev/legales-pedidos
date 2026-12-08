import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { InvalidInbox, readInbox } from './inbox.ts';
import { processInbox } from './intake.ts';
import { buildReport } from './report.ts';
import { overview } from './overview.ts';
import type { Report } from './types.ts';

const USAGE = 'Usage: node src/cli.ts <inbox> [--output <file>]';

function readArguments(argv: string[]): { inbox: string; output?: string } | null {
  try {
    const { values, positionals } = parseArgs({
      args: argv, allowPositionals: true, strict: true, options: { output: { type: 'string' } },
    });
    const [inbox, ...rest] = positionals;
    if (inbox === undefined || rest.length > 0 || values.output === '') return null;
    return values.output === undefined ? { inbox } : { inbox, output: values.output };
  } catch {
    return null;
  }
}

async function main(argv: string[]): Promise<void> {
  const args = readArguments(argv);
  if (args === null) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  let report: Report;
  try {
    const { messages, errors, expected } = await readInbox(args.inbox);
    const result = processInbox(messages);
    report = buildReport({ readMessages: messages.length, readErrors: errors, result, expected });
  } catch (e) {
    if (!(e instanceof InvalidInbox)) throw e;
    console.error(e.message);
    process.exitCode = 1;
    return;
  }

  console.log(overview(report));

  if (args.output !== undefined) {
    try {
      await writeFile(resolve(args.output), JSON.stringify(report, null, 2) + '\n');
    } catch (e) {
      const code = e instanceof Error && 'code' in e ? String(e.code) : 'unknown';
      console.error(`No se pudo escribir ${args.output}: ${code}`);
      process.exitCode = 1;
    }
  }
}

await main(process.argv.slice(2));
