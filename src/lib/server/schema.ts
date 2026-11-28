/**
 * Ordered schema migrations. Each entry is a list of statements applied in one
 * transaction. Never edit an entry that has shipped; append a new one.
 */
export const MIGRATIONS: string[][] = [
  [
    `create table app_settings (
      key text primary key,
      value jsonb not null
    )`,
    `create table games (
      id uuid primary key,
      name text not null,
      status text not null check (status in ('live', 'finished')),
      settings jsonb not null,
      version int not null default 1,
      event_seq int not null default 0,
      current_round int not null default 1,
      timer jsonb,
      result jsonb,
      started_at timestamptz not null default now(),
      ended_at timestamptz
    )`,
    // At most one live game at a time, enforced by the database.
    `create unique index games_one_live on games ((true)) where status = 'live'`,
    `create index games_ended_at on games (ended_at desc)`,
    `create table game_teams (
      id uuid primary key,
      game_id uuid not null references games (id) on delete cascade,
      name text not null,
      color text not null,
      logo text,
      position int not null,
      score int not null default 0,
      final_rank int,
      removed_at timestamptz
    )`,
    `create index game_teams_game on game_teams (game_id, position)`,
    `create table rounds (
      game_id uuid not null references games (id) on delete cascade,
      number int not null,
      name text,
      started_at timestamptz not null default now(),
      ended_at timestamptz,
      primary key (game_id, number)
    )`,
    // Append-only audit log. 'undo' and 'redo' rows point at the adjust row they
    // reverse or restore and carry the effective delta, so sum(delta) per team
    // always equals that team's score.
    `create table score_events (
      id uuid primary key,
      game_id uuid not null references games (id) on delete cascade,
      seq int not null,
      team_id uuid not null references game_teams (id) on delete cascade,
      round_number int not null,
      kind text not null check (kind in ('adjust', 'undo', 'redo')),
      delta int not null,
      note text,
      target_event_id uuid references score_events (id),
      batch_id uuid not null,
      state text check (state in ('active', 'undone', 'discarded')),
      created_at timestamptz not null default now(),
      unique (game_id, seq)
    )`,
    `create index score_events_undo on score_events (game_id, state, seq) where kind = 'adjust'`,
    // Idempotency: a command id is applied at most once per game.
    `create table commands (
      game_id uuid not null references games (id) on delete cascade,
      command_id uuid not null,
      created_at timestamptz not null default now(),
      primary key (game_id, command_id)
    )`,
    `create table login_attempts (
      id bigserial primary key,
      ip text not null,
      at timestamptz not null default now()
    )`,
    `create index login_attempts_ip on login_attempts (ip, at)`,
    `create table display_clients (
      id text primary key,
      last_seen timestamptz not null default now()
    )`,
  ],
  // Per-team entrance effect, and what the audience display is showing.
  [
    `alter table game_teams add column entrance text not null default 'random'`,
    `alter table games add column display_view text not null default 'board'`,
    `alter table games add column intro_seq int not null default 0`,
  ],
  // How many teams of a finished scoreboard the host has revealed so far, last
  // place first. Null means there is nothing to step through (a live game, or a
  // result from before this existed), so everything shows.
  [`alter table games add column revealed int`],
];
