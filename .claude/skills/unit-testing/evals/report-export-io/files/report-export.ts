import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface Finding {
  file: string;
  line: number;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface ExportResult {
  path: string;
  counts: Record<Finding['severity'], number>;
  notified: boolean;
}

function toMarkdown(prNumber: number, findings: Finding[]): string {
  const lines = [`# Review report for PR #${prNumber}`, ''];
  if (findings.length === 0) {
    lines.push('No findings.');
  } else {
    for (const f of findings) {
      lines.push(`- **${f.severity}** \`${f.file}:${f.line}\` ${f.message}`);
    }
  }
  return lines.join('\n') + '\n';
}

export async function exportReport(
  outDir: string,
  prNumber: number,
  findings: Finding[],
  webhookUrl?: string,
): Promise<ExportResult> {
  const counts = { info: 0, warning: 0, error: 0 };
  for (const f of findings) counts[f.severity] += 1;

  await mkdir(outDir, { recursive: true });
  const path = join(outDir, `pr-${prNumber}.md`);
  await writeFile(path, toMarkdown(prNumber, findings), 'utf8');

  let notified = false;
  if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prNumber, counts, path }),
    });
    if (!res.ok) {
      throw new Error(`webhook failed with status ${res.status}`);
    }
    notified = true;
  }

  return { path, counts, notified };
}
