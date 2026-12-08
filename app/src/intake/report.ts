import { evaluate } from './evaluate.ts';
import type { ReadError, Expected, Report, IntakeResult } from './types.ts';

export function buildReport(e: {
  readMessages: number;
  readErrors: ReadError[];
  result: IntakeResult;
  expected: Expected | null;
}): Report {
  const { readMessages, readErrors, result, expected } = e;
  return {
    readMessages,
    readErrors,
    ...result,
    evaluation: expected === null ? null : evaluate(result, readErrors, expected),
  };
}
