import { readFile } from 'node:fs/promises';

// The local fixture uses the production RPCs over an in-memory PostgreSQL database.
// Existing fixture account credentials and brokerage or billing records stay in SQLite.
export function previewLeagueRepository(authStore) {
  let database;

  async function initialize() {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite();
    try {
      await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;');
      for (const filename of ['terminal.sql', 'market-edition-leagues.sql', 'community-forum.sql']) {
        await db.exec(await readFile(new URL('../supabase/' + filename, import.meta.url), 'utf8'));
      }
      return db;
    } catch (error) {
      await db.close();
      throw error;
    }
  }

  async function run(sql, actor, action, input) {
    const db = await (database ??= initialize());
    if (actor) {
      const row = await authStore.findUserById(actor);
      if (row?.kind !== 'user') return { error: 'signin' };
      await db.query(`INSERT INTO public.terminal_users (id, kind, email, password_hash, created_at)
        VALUES ($1, 'user', $2, 'isolated-preview', $3) ON CONFLICT (id) DO NOTHING`,
      [row.id, row.id + '@fixtures.invalid', row.created_at]);
    }
    const result = await db.query(sql, [actor, action, JSON.stringify(input)]);
    return result.rows[0]?.payload ?? null;
  }

  return {
    forumRpc: (actor, action, input) => run('SELECT public.nortivo_forum_rpc($1, $2, $3) AS payload', actor, action, input),
    leagueRpc: (actor, action, input) => run('SELECT public.nortivo_league_rpc($1, $2, $3) AS payload', actor, action, input),
    leagueGame: (actor, action, input) => run('SELECT public.nortivo_league_game($1, $2, $3) AS payload', actor, action, input),
    async close() {
      if (database) await (await database).close();
    },
  };
}
