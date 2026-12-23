const { Client } = require('pg');

const SRC = 'postgresql://postgres:QhnWOAKrkUMXMiImOsmSQTofrexxVmFz@tokaido.proxy.rlwy.net:38103/railway';
const DST = 'postgresql://neondb_owner:npg_3WAOthGKf7Sp@ep-fancy-king-av4xkmb0.c-11.us-east-1.aws.neon.tech/neondb?sslmode=require';

const BATCH = 200; // rows per page / insert

// Insert order — parent tables before children
const TABLES = [
  'User', 'Profile', 'Account', 'Card', 'Device', 'RefreshToken',
  'OtpCode', 'Transaction', 'Transfer', 'Beneficiary', 'Notification',
  'AuditLog', 'Portfolio', 'Investment', 'Watchlist', 'Loan', 'LoanPayment',
  'SavingsGoal', 'SupportTicket', 'SupportMessage', 'Dispute',
  'InsuranceQuote', 'CryptoOrder', 'Deposit', 'DepositSettings',
  'StandingOrder', 'DirectDebit', 'ExchangeRate',
  'CardAttemptLog', 'AdminNotification',
];

function serialize(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return val;
  if (Buffer.isBuffer(val)) return val;
  if (typeof val === 'object' || Array.isArray(val)) return JSON.stringify(val);
  return val;
}

async function migrateTable(src, dst, table) {
  const { rows: [{ count }] } = await src.query(`SELECT COUNT(*) FROM "${table}"`);
  const total = parseInt(count, 10);
  if (total === 0) {
    console.log(`  ${table}: empty, skipping`);
    return;
  }

  let cols = null;
  let inserted = 0, skipped = 0, offset = 0;

  while (offset < total) {
    const { rows } = await src.query(
      `SELECT * FROM "${table}" ORDER BY 1 LIMIT $1 OFFSET $2`,
      [BATCH, offset]
    );
    if (rows.length === 0) break;

    if (!cols) cols = Object.keys(rows[0]).map(c => `"${c}"`).join(', ');
    const colCount = Object.keys(rows[0]).length;

    // Build a single multi-row INSERT for the whole batch
    const params = [];
    const valueSets = rows.map((row, ri) => {
      const vals = Object.values(row).map(serialize);
      vals.forEach(v => params.push(v));
      const placeholders = vals.map((_, ci) => `$${ri * colCount + ci + 1}`).join(', ');
      return `(${placeholders})`;
    });

    try {
      await dst.query(
        `INSERT INTO "${table}" (${cols}) VALUES ${valueSets.join(', ')} ON CONFLICT DO NOTHING`,
        params
      );
      inserted += rows.length;
    } catch (e) {
      // Batch had a conflict — fall back to row-by-row for this batch
      for (const row of rows) {
        const vals = Object.values(row).map(serialize);
        const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
        try {
          await dst.query(
            `INSERT INTO "${table}" (${cols}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
            vals
          );
          inserted++;
        } catch (e2) {
          skipped++;
          if (skipped <= 2) console.log(`    skip in ${table}: ${e2.message.slice(0, 100)}`);
        }
      }
    }

    offset += rows.length;
    if (total > BATCH) process.stdout.write(`\r  ${table}: ${offset}/${total}...  `);
  }

  if (total > BATCH) process.stdout.write('\r');
  console.log(`  ${table}: ${inserted} inserted, ${skipped} skipped (of ${total})`);
}

async function migrate() {
  const src = new Client({ connectionString: SRC, ssl: { rejectUnauthorized: false } });
  const dst = new Client({ connectionString: DST });

  await src.connect();
  await dst.connect();
  console.log('Connected to both databases.\n');

  console.log('Clearing Neon tables...');
  const tableList = TABLES.map(t => `"${t}"`).join(', ');
  await dst.query(`TRUNCATE ${tableList} CASCADE`);
  console.log('Done. Starting import...\n');

  for (const table of TABLES) {
    try {
      await migrateTable(src, dst, table);
    } catch (e) {
      console.log(`  ${table}: ERROR — ${e.message.slice(0, 120)}`);
    }
  }

  await src.end();
  await dst.end();
  console.log('\nMigration complete.');
}

migrate().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
