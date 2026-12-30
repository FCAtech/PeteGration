create table if not exists customers (
  id text primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists projects (
  id text primary key,
  customer_id text not null references customers(id),
  name text not null,
  source_type text not null,
  include_onedrive boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists connections (
  project_id text not null references projects(id),
  side text not null,
  tenant_id text not null default '',
  client_id text not null default '',
  client_secret_enc text not null default '',
  primary key (project_id, side)
);

create table if not exists mailbox_users (
  id text primary key,
  project_id text not null references projects(id),
  side text not null,
  email text not null,
  status text not null default 'unchecked',
  error_what text not null default '',
  error_fix text not null default '',
  unique (project_id, side, email)
);

create table if not exists user_maps (
  project_id text not null references projects(id),
  source_email text not null,
  dest_email text not null,
  primary key (project_id, source_email)
);

create table if not exists jobs (
  id text primary key,
  project_id text not null references projects(id),
  mode text not null,
  status text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists job_users (
  job_id text not null references jobs(id),
  source_email text not null,
  dest_email text not null,
  status text not null default 'waiting',
  copied integer not null default 0,
  failed integer not null default 0,
  error_what text not null default '',
  error_fix text not null default '',
  primary key (job_id, source_email)
);

create table if not exists watermarks (
  project_id text not null references projects(id),
  source_email text not null,
  item_key text not null,
  change_key text not null,
  dest_id text not null default '',
  primary key (project_id, source_email, item_key)
);
