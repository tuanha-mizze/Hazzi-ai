-- Quota, usage and conversation history for the Telegram bot.
-- Mirrors the schema in the Python version's store.py (same tables, same semantics).

create table if not exists bot_users (
    user_id bigint primary key,
    daily_limit integer,
    banned boolean not null default false
);

create table if not exists bot_usage (
    user_id bigint not null,
    day date not null,
    tokens integer not null default 0,
    primary key (user_id, day)
);

create table if not exists bot_history (
    id bigserial primary key,
    user_id bigint not null,
    role text not null check (role in ('user', 'assistant')),
    content text not null,
    created_at timestamptz not null default now()
);
create index if not exists idx_bot_history_user on bot_history(user_id, id);

create table if not exists bot_last_reply (
    user_id bigint primary key,
    content text not null
);

-- Row Level Security: this schema is only ever touched by the Edge Function
-- using the service role key, never by a client-side anon key.
alter table bot_users enable row level security;
alter table bot_usage enable row level security;
alter table bot_history enable row level security;
alter table bot_last_reply enable row level security;
