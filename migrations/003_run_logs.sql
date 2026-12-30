create table if not exists run_logs (
  id text primary key,
  project_id text not null,
  job_id text not null default '',
  kind text not null,
  created_at timestamptz not null default now(),
  body text not null
);

alter table jobs add column if not exists bytes_done bigint not null default 0;
alter table jobs add column if not exists bytes_total bigint not null default 0;
alter table jobs add column if not exists size_note text not null default '';

create index if not exists run_logs_project_kind on run_logs (project_id, kind, created_at);
