alter table mailbox_users add column if not exists display_name text not null default '';
alter table mailbox_users add column if not exists mailbox_kind text not null default '';
