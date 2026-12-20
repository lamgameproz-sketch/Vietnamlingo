-- Chạy file này trong Neon SQL Editor
create table if not exists users (
  id          serial primary key,
  google_sub  text unique not null,
  email       text,
  gname       text default '',
  name        text not null default '',
  role        text not null default 'user',   -- 'admin' | 'user' (người đăng nhập đầu tiên = admin)
  grade       int  default 0,
  xp          int  default 0,
  streak      int  default 0,
  last_day    text default '',
  state       jsonb not null default '{}',
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);
create table if not exists friendships (
  a int not null references users(id) on delete cascade,   -- người gửi lời mời
  b int not null references users(id) on delete cascade,   -- người nhận
  status text not null default 'pending',                  -- 'pending' | 'accepted'
  created_at timestamptz default now(),
  primary key (a, b)
);
create table if not exists messages (
  id bigserial primary key,
  from_id int not null references users(id) on delete cascade,
  to_id   int not null references users(id) on delete cascade,
  txt text not null,
  created_at timestamptz default now()
);
create index if not exists msg_pair on messages (from_id, to_id, id);
create index if not exists users_xp on users (xp desc);
