// Demo fixture for the DevDigest CI check. Intentionally vulnerable. Do not merge.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Client } from 'pg';

export async function searchUsers(db: Client, req: IncomingMessage, res: ServerResponse) {
  const name = new URL(req.url ?? '/', 'http://localhost').searchParams.get('name') ?? '';
  const result = await db.query(`SELECT id, email, password_hash FROM users WHERE name = '${name}'`);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(result.rows));
}
