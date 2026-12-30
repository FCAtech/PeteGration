alter table connections add column if not exists host text not null default '';
alter table connections add column if not exists port integer not null default 0;
alter table connections add column if not exists username text not null default '';
alter table connections add column if not exists use_ssl boolean not null default true;
alter table connections add column if not exists discover_note text not null default '';

alter table mailbox_users add column if not exists source_username text not null default '';
alter table mailbox_users add column if not exists source_password_enc text not null default '';
alter table mailbox_users add column if not exists note text not null default '';

alter table run_logs add column if not exists payload text not null default '';
