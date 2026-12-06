/**
 * Guard against a whole class of bug in the browser-side scrapers.
 *
 * A `page.evaluate` body is serialised and run inside the page, where the
 * Node scope does not exist. Esbuild (with `keepNames`) wraps a named
 * function or an arrow const in a `__name` helper, and that helper does
 * not exist in the page context — so the page throws
 * "ReferenceError: __name is not defined" and the scrape fails with an
 * error that says nothing about the cause.
 *
 * The rule is therefore that an evaluate body may not declare a function
 * or an arrow const of its own. Inline expressions are fine, and data
 * passed in through the argument object is fine.
 *
 * The check is run against the bundled output, because the `__name` call
 * only appears after esbuild has transformed the source.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENTRY = 'server/scrapers/extract.ts';

/**
 * The bodies of every `page.evaluate` call, located by matching braces
 * from the arrow function's body to its closing brace.
 */
function evaluateBodies(source: string): string[] {
  const bodies: string[] = [];
  const pattern = /\.evaluate\(/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    const arrow = source.indexOf('=>', match.index);
    if (arrow === -1 || arrow > match.index + 400) continue;

    const open = source.indexOf('{', arrow);
    if (open === -1) continue;

    let depth = 0;
    let index = open;
    while (index < source.length) {
      const char = source[index];
      if (char === '{') depth++;
      else if (char === '}') {
        depth--;
        if (depth === 0) break;
      }
      index++;
    }
    if (index < source.length) bodies.push(source.slice(open, index + 1));
  }

  return bodies;
}

const outdir = mkdtempSync(join(tmpdir(), 'evaluate-guard-'));

try {
  const result = await build({
    entryPoints: [ENTRY],
    bundle: true,
    platform: 'node',
    format: 'esm',
    keepNames: true,
    external: ['playwright'],
    write: false,
    outdir,
  });

  const output = result.outputFiles?.[0]?.text ?? '';
  const bodies = evaluateBodies(output);

  if (bodies.length === 0) {
    console.error('No page.evaluate bodies were found — the check cannot run.');
    process.exit(1);
  }

  let failed = 0;
  bodies.forEach((body, index) => {
    if (!body.includes('__name')) return;
    failed++;
    console.error(`\nevaluate body #${index + 1} references __name:`);
    const lines = body.split('\n');
    lines.forEach((line, lineIndex) => {
      if (line.includes('__name')) {
        console.error(`  line ${lineIndex + 1}: ${line.trim()}`);
      }
    });
  });

  if (failed > 0) {
    console.error(
      `\n${failed} evaluate body/bodies would fail in the browser with ` +
        '"ReferenceError: __name is not defined".\n' +
        'Write the helper as an inline expression, or move it out of the page.',
    );
    process.exit(1);
  }

  console.log(
    `Checked ${bodies.length} page.evaluate body/bodies — none reference __name.`,
  );
} finally {
  rmSync(outdir, { recursive: true, force: true });
}
