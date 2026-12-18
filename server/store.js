import { randomBytes } from 'node:crypto';
import pg from 'pg';

const WINDOW_SECONDS = 900;
const IP_LIMIT = 6;
const MAILBOX_LIMIT = 4;

export function createStore(connection) {
  const pool = new pg.Pool({
    ...connection,
    max: 4,
    connectionTimeoutMillis: 2500,
    idleTimeoutMillis: 5000,
    query_timeout: 4000,
    statement_timeout: 3000,
    allowExitOnIdle: true,
    application_name: 'redrock-intake',
  });

  // Do not emit database errors or any query, request or connection values in application logs.
  pool.on('error', () => {});

  return {
    async accept(inquiry, ipKey, emailKey) {
      const client = await pool.connect();
      let failed;
      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL synchronous_commit = on');
        // Serialize retries of the same request ID. A hash collision serializes two requests safely.
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [inquiry.requestId]);
        const { rows: [previous] } = await client.query(`
          SELECT reference,
                 (name = $2 AND email = $3 AND company = $4 AND message = $5) AS same_payload
          FROM redrock_inquiries.inquiry WHERE request_id = $1
        `, [inquiry.requestId, inquiry.name, inquiry.email, inquiry.company, inquiry.message]);
        if (previous) {
          await client.query('COMMIT');
          return previous.same_payload ? { reference: previous.reference } : { conflict: true };
        }

        const { rows: [{ expiry }] } = await client.query(`
          SELECT (
            floor(extract(epoch FROM statement_timestamp()) / $1::integer) * $1::integer + $1::integer
          )::double precision AS expiry
        `, [WINDOW_SECONDS]);
        for (const [scope, subject, limit] of [['ip', ipKey, IP_LIMIT], ['email', emailKey, MAILBOX_LIMIT]]) {
          const { rowCount } = await client.query(`
            INSERT INTO redrock_inquiries.rate_window AS rate (scope, subject, expires_at, attempts)
            VALUES ($1, $2, to_timestamp($3), 1)
            ON CONFLICT (scope, subject, expires_at) DO UPDATE SET attempts = rate.attempts + 1
            WHERE rate.attempts < $4
          `, [scope, subject, expiry, limit]);
          if (rowCount === 0) {
            await client.query('ROLLBACK');
            return { retryAfter: Math.min(WINDOW_SECONDS, Math.max(1, Math.ceil(expiry - Date.now() / 1000))) };
          }
        }

        const reference = 'RR-' + randomBytes(12).toString('hex').toUpperCase();
        await client.query(`
          INSERT INTO redrock_inquiries.inquiry (request_id, reference, name, email, company, message)
          VALUES ($1, $2, $3, $4, $5, $6)
        `, [inquiry.requestId, reference, inquiry.name, inquiry.email, inquiry.company, inquiry.message]);
        await client.query(`
          WITH expired AS (
            SELECT ctid FROM redrock_inquiries.rate_window
            WHERE expires_at <= transaction_timestamp()
            ORDER BY expires_at
            LIMIT 128 FOR UPDATE SKIP LOCKED
          )
          DELETE FROM redrock_inquiries.rate_window AS rate
          USING expired WHERE rate.ctid = expired.ctid
        `);
        await client.query('COMMIT');
        return { reference };
      } catch (error) {
        // Discard an uncertain connection. If COMMIT was interrupted, the UUID resolves a safe retry.
        failed = error;
        throw error;
      } finally {
        client.release(failed);
      }
    },
    close() {
      return pool.end();
    },
  };
}
