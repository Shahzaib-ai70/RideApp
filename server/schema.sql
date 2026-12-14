create extension if not exists pgcrypto;

create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  display_name text not null default '',
  email_verified_at timestamptz,
  created_at timestamptz not null default now(),
  constraint app_users_display_name_length check (char_length(display_name) <= 80)
);

create table if not exists email_verification_tokens (
  token_hash text primary key,
  user_id uuid not null references app_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists email_verification_tokens_expiry_idx
  on email_verification_tokens (expires_at);

create table if not exists account_deletion_tokens (
  token_hash text primary key,
  email text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists account_deletion_tokens_expiry_idx
  on account_deletion_tokens (expires_at);

create table if not exists private_file_deletion_queue (
  path text primary key,
  created_at timestamptz not null default now()
);

create table if not exists email_send_limits (
  email text primary key,
  window_started_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  send_count integer not null default 1,
  updated_at timestamptz not null default now()
);

create index if not exists email_send_limits_updated_idx on email_send_limits (updated_at);

create table if not exists user_sessions (
  token_hash text primary key,
  user_id uuid not null references app_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists user_sessions_user_idx on user_sessions (user_id);
create index if not exists user_sessions_expiry_idx on user_sessions (expires_at);

create table if not exists driver_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references app_users(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 80),
  vehicle_type text not null check (vehicle_type in ('Bike', 'Rickshaw', 'Car', 'Premium')),
  vehicle_make text not null check (char_length(vehicle_make) between 1 and 80),
  vehicle_model text not null check (char_length(vehicle_model) between 1 and 80),
  vehicle_year integer not null check (vehicle_year between 1980 and 2100),
  documents jsonb not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'needs_changes', 'rejected')),
  review_note text not null default '',
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

create index if not exists driver_applications_status_idx
  on driver_applications (status, submitted_at desc);

alter table driver_applications
  add column if not exists vehicle_color text not null default '',
  add column if not exists vehicle_registration_number text not null default '',
  add column if not exists driver_photo_path text;

create table if not exists driver_presence (
  user_id uuid primary key references app_users(id) on delete cascade,
  vehicle text not null check (vehicle in ('Bike', 'Rickshaw', 'Car', 'Premium')),
  is_online boolean not null default false,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now()
);

create index if not exists driver_presence_online_idx
  on driver_presence (vehicle, updated_at desc) where is_online;

create table if not exists payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 40),
  payment_instructions text not null default '' check (char_length(payment_instructions) <= 500),
  is_active boolean not null default true,
  is_cash boolean not null default false,
  created_at timestamptz not null default now()
);

alter table payment_methods
  add column if not exists payment_instructions text not null default ''
  check (char_length(payment_instructions) <= 500);

create unique index if not exists payment_methods_name_lower_idx
  on payment_methods (lower(name));
create unique index if not exists payment_methods_cash_idx
  on payment_methods (is_cash) where is_cash;

insert into payment_methods (name, is_active, is_cash)
values ('Cash', true, true)
on conflict do nothing;

create table if not exists driver_payment_methods (
  user_id uuid not null references app_users(id) on delete cascade,
  payment_method_id uuid not null references payment_methods(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, payment_method_id)
);

create table if not exists driver_custom_payment_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 40),
  payment_details text not null check (char_length(btrim(payment_details)) between 3 and 500),
  created_at timestamptz not null default now()
);

create unique index if not exists driver_custom_payment_methods_user_name_idx
  on driver_custom_payment_methods (user_id, lower(name));

create table if not exists driver_wallets (
  user_id uuid primary key references app_users(id) on delete cascade,
  balance_pkr bigint not null default 0 check (balance_pkr >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists wallet_top_up_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  payment_method_id uuid not null references payment_methods(id) on delete restrict,
  amount_pkr integer not null check (amount_pkr between 1 and 1000000),
  transaction_reference text check (
    transaction_reference is null
    or char_length(transaction_reference) between 3 and 120
  ),
  receipt_path text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text
);

alter table wallet_top_up_requests
 alter column transaction_reference drop not null;
alter table wallet_top_up_requests
 add column if not exists receipt_path text;

create index if not exists wallet_top_up_requests_user_idx
  on wallet_top_up_requests (user_id, created_at desc);
create index if not exists wallet_top_up_requests_review_idx
  on wallet_top_up_requests (status, created_at asc);
create unique index if not exists wallet_top_up_requests_one_pending_user_idx
  on wallet_top_up_requests (user_id) where status='pending';
create unique index if not exists wallet_top_up_requests_approved_reference_idx
  on wallet_top_up_requests (payment_method_id, lower(transaction_reference))
  where status='approved';

create table if not exists ride_requests (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references app_users(id) on delete cascade,
  driver_id uuid references app_users(id) on delete set null,
  pickup_address text not null check (char_length(pickup_address) between 1 and 300),
  destination_address text not null check (char_length(destination_address) between 1 and 300),
  pickup_latitude double precision not null check (pickup_latitude between -90 and 90),
  pickup_longitude double precision not null check (pickup_longitude between -180 and 180),
  destination_latitude double precision not null check (destination_latitude between -90 and 90),
  destination_longitude double precision not null check (destination_longitude between -180 and 180),
  vehicle text not null check (vehicle in ('Bike', 'Rickshaw', 'Car', 'Premium')),
  offered_fare integer not null check (offered_fare between 1 and 1000000),
  cash_collected boolean not null default false,
  last_driver_latitude double precision,
  last_driver_longitude double precision,
  last_driver_location_at timestamptz,
  status text not null default 'searching'
    check (status in ('searching', 'accepted', 'cancelled', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table ride_requests
  add column if not exists cash_collected boolean not null default false;

alter table ride_requests
  add column if not exists driver_offer_id uuid references app_users(id) on delete set null,
  add column if not exists driver_offer_fare integer,
  add column if not exists driver_offer_status text;

alter table ride_requests
  add column if not exists last_driver_latitude double precision,
  add column if not exists last_driver_longitude double precision,
  add column if not exists last_driver_location_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ride_requests_driver_offer_fare_check'
  ) then
    alter table ride_requests
      add constraint ride_requests_driver_offer_fare_check
      check (driver_offer_fare is null or driver_offer_fare between 1 and 1000000);
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'ride_requests_driver_offer_status_check'
  ) then
    alter table ride_requests
      add constraint ride_requests_driver_offer_status_check
      check (driver_offer_status is null or driver_offer_status in ('pending', 'rejected', 'accepted'));
  end if;
end $$;

create index if not exists ride_requests_searching_idx
  on ride_requests (vehicle, created_at desc) where status = 'searching';
create index if not exists ride_requests_rider_idx
  on ride_requests (rider_id, created_at desc);
create index if not exists ride_requests_driver_idx
  on ride_requests (driver_id, updated_at desc) where driver_id is not null;

create table if not exists ride_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references ride_requests(id) on delete cascade,
  sender_id uuid not null references app_users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists ride_messages_request_idx
  on ride_messages (request_id, created_at, id);

create table if not exists driver_ratings (
  request_id uuid primary key references ride_requests(id) on delete cascade,
  rider_id uuid not null references app_users(id) on delete cascade,
  driver_id uuid not null references app_users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now()
);

create index if not exists driver_ratings_driver_idx
  on driver_ratings (driver_id, created_at desc);

create table if not exists ride_reports (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references ride_requests(id) on delete cascade,
  reporter_id uuid not null references app_users(id) on delete cascade,
  reported_user_id uuid not null references app_users(id) on delete cascade,
  category text not null check (category in (
    'safety', 'behavior', 'vehicle', 'fare', 'other'
  )),
  details text not null default '' check (char_length(details) <= 1500),
  status text not null default 'open'
    check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by text,
  review_note text not null default '',
  unique (request_id, reporter_id)
);

create index if not exists ride_reports_status_created_idx
  on ride_reports (status, created_at desc);
create index if not exists ride_reports_reported_user_idx
  on ride_reports (reported_user_id, created_at desc);

create table if not exists account_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  restricted_until timestamptz,
  reason text not null check (char_length(reason) between 5 and 500),
  created_by text not null,
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by text
);

create unique index if not exists account_restrictions_active_user_idx
  on account_restrictions (user_id) where lifted_at is null;
create index if not exists account_restrictions_expiry_idx
  on account_restrictions (restricted_until) where lifted_at is null;

create table if not exists driver_request_dismissals (
  request_id uuid not null references ride_requests(id) on delete cascade,
  driver_id uuid not null references app_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (request_id, driver_id)
);

create index if not exists app_users_email_idx on app_users (lower(email));

create table if not exists support_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists support_conversations_one_open_per_user_idx
  on support_conversations (user_id) where status = 'open';
create index if not exists support_conversations_status_updated_idx
  on support_conversations (status, updated_at desc);

create table if not exists support_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references support_conversations(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'admin')),
  sender_user_id uuid references app_users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists support_messages_conversation_idx
  on support_messages (conversation_id, created_at, id);
