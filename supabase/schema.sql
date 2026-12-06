-- Library Management and Resource Reservation System: database
-- Run this whole file once in Supabase: SQL Editor > New query > paste > Run.
-- Running it again DELETES all data and starts fresh.
--
-- Supabase Auth is not used. Accounts are rows in our own table, passwords are
-- hashed, and the app can only call the functions listed at the bottom. It
-- cannot read or change any table directly.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

drop table if exists problem_reports, ratings, waitlist, loans, reservations,
  busy_slots, sessions, books, spaces, users cascade;

-- ------------------------------------------------------------ Tables
create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  notify_waitlist boolean not null default true,
  notify_due boolean not null default true,
  created_at timestamptz not null default now()
);
create table sessions (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);
create table spaces (
  id text primary key, name text not null, floor int not null,
  type text not null check (type in ('cubicle', 'room')),
  feature text not null default '', sort int not null
);
-- Demo timetable: hours already booked by other students every "today"
create table busy_slots (
  space_id text not null references spaces on delete cascade,
  start_hour int not null,
  primary key (space_id, start_hour)
);
create table reservations (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  space_id text not null references spaces,
  day date not null,
  start_hour int not null check (start_hour between 8 and 15),
  hours int not null default 1 check (hours between 1 and 2),
  created_at timestamptz not null default now()
);
create table books (
  id text primary key, short text not null, title text not null, author text not null,
  category text not null, copies int not null,
  out_elsewhere int not null default 0,   -- copies held by students outside this demo
  others_waiting int not null default 0,  -- people already in the queue
  rating numeric(2,1) not null, ratings int not null, about text not null,
  listed boolean not null default true, sort int not null
);
create table loans (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  book_id text not null references books,
  due date not null,
  unique (user_id, book_id)
);
create table waitlist (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  book_id text not null references books,
  unique (user_id, book_id)
);
create table ratings (
  user_id uuid not null references users on delete cascade,
  book_id text not null references books,
  stars int not null check (stars between 1 and 5),
  primary key (user_id, book_id)
);
create table problem_reports (
  id bigint generated always as identity primary key,
  user_id uuid references users on delete set null,
  problem text not null check (char_length(problem) between 10 and 300),
  created_at timestamptz not null default now()
);

-- Row level security with no policies: the public key cannot touch any table.
alter table users enable row level security;
alter table sessions enable row level security;
alter table spaces enable row level security;
alter table busy_slots enable row level security;
alter table reservations enable row level security;
alter table books enable row level security;
alter table loans enable row level security;
alter table waitlist enable row level security;
alter table ratings enable row level security;
alter table problem_reports enable row level security;
revoke all on users, sessions, spaces, busy_slots, reservations, books, loans,
  waitlist, ratings, problem_reports from anon, authenticated;

-- ------------------------------------------------------------ Helpers (private)
create or replace function today() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Karachi')::date $$;

-- Who is calling? Stops with SESSION_EXPIRED if the token is not valid.
create or replace function current_user_id(p_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select user_id into uid from sessions where token = p_token and expires_at > now();
  if uid is null then raise exception 'SESSION_EXPIRED'; end if;
  return uid;
end $$;

create or replace function new_session(p_user uuid) returns uuid
language sql security definer set search_path = public as
$$ insert into sessions (user_id) values (p_user) returning token $$;

create or replace function copies_free(p_book text) returns int
language sql stable security definer set search_path = public as $$
  select greatest(b.copies - b.out_elsewhere
         - (select count(*) from loans l where l.book_id = b.id), 0)::int
  from books b where b.id = p_book
$$;

-- ------------------------------------------------------------ Accounts
create or replace function sign_up(p_name text, p_email text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare mail text := lower(trim(p_email)); uid uuid;
begin
  if char_length(trim(coalesce(p_name, ''))) not between 2 and 60 then
    raise exception 'Enter your name (2 to 60 characters).'; end if;
  if mail is null or mail !~ '^f[0-9]{6}@cfd\.nu\.edu\.pk$' then
    raise exception 'Enter your university email, f2XXXXX@cfd.nu.edu.pk.'; end if;
  if char_length(coalesce(p_password, '')) not between 8 and 72 then
    raise exception 'Use a password of 8 to 72 characters.'; end if;
  insert into users (name, email, password_hash)
  values (trim(p_name), mail, crypt(p_password, gen_salt('bf')))
  on conflict (email) do nothing returning id into uid;
  if uid is null then raise exception 'An account with this email already exists.'; end if;
  return new_session(uid);
end $$;

create or replace function log_in(p_email text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare u users;
begin
  select * into u from users where email = lower(trim(p_email));
  if u.id is null or u.password_hash <> crypt(coalesce(p_password, ''), u.password_hash) then
    raise exception 'Email or password is wrong. Try again or contact the library.';
  end if;
  delete from sessions where expires_at <= now();
  return new_session(u.id);
end $$;

create or replace function log_out(p_token uuid) returns void
language sql security definer set search_path = public as
$$ delete from sessions where token = p_token $$;

-- ------------------------------------------------------------ Reading
-- Everything the screens need. Without a token only spaces and books are returned.
create or replace function get_data(p_token uuid default null) returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid; result jsonb;
begin
  if p_token is not null then uid := current_user_id(p_token); end if;

  result := jsonb_build_object(
    'spaces', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'floor', s.floor, 'type', s.type, 'feature', s.feature,
        'taken', (select coalesce(jsonb_agg(distinct lpad(h::text, 2, '0') || ':00'), '[]') from (
            select start_hour as h from busy_slots where space_id = s.id
            union all
            select g from reservations r, generate_series(r.start_hour, r.start_hour + r.hours - 1) g
            where r.space_id = s.id and r.day = today() and r.user_id is distinct from uid) t),
        'takenTomorrow', (select coalesce(jsonb_agg(distinct lpad(g::text, 2, '0') || ':00'), '[]')
            from reservations r, generate_series(r.start_hour, r.start_hour + r.hours - 1) g
            where r.space_id = s.id and r.day = today() + 1 and r.user_id is distinct from uid)
      ) order by s.sort), '[]') from spaces s),
    'books', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id, 'short', b.short, 'title', b.title, 'author', b.author, 'category', b.category,
        'copies', b.copies, 'free', copies_free(b.id), 'rating', b.rating, 'about', b.about, 'listed', b.listed,
        'ratings', b.ratings + (select count(*) from ratings x where x.book_id = b.id and x.user_id is distinct from uid)
      ) order by b.sort), '[]') from books b));

  if uid is not null then
    result := result || jsonb_build_object(
      'user', (select jsonb_build_object('name', name, 'email', email,
          'settings', jsonb_build_object('waitlist', notify_waitlist, 'due', notify_due))
          from users where id = uid),
      'reservations', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'space', space_id, 'day', case when day = today() then 'Today' else 'Tomorrow' end,
          'start', lpad(start_hour::text, 2, '0') || ':00', 'hours', hours) order by day, start_hour), '[]')
          from reservations where user_id = uid and day in (today(), today() + 1)),
      'past', (select count(*) from reservations where user_id = uid and day < today()),
      'loans', (select coalesce(jsonb_agg(jsonb_build_object(
          'book', book_id, 'due', to_char(due, 'YYYY-MM-DD') || 'T12:00:00') order by id), '[]')
          from loans where user_id = uid),
      'waitlist', (select coalesce(jsonb_agg(jsonb_build_object('book', w.book_id,
          'position', b.others_waiting + (select count(*) from waitlist x where x.book_id = w.book_id and x.id <= w.id)
          ) order by w.id), '[]') from waitlist w join books b on b.id = w.book_id where w.user_id = uid),
      'myRatings', (select coalesce(jsonb_object_agg(book_id, stars), '{}') from ratings where user_id = uid));
  end if;
  return result::json;
end $$;

-- ------------------------------------------------------------ Study spaces
create or replace function reserve_space(p_token uuid, p_space text, p_day text, p_hour int, p_hours int default 1)
returns bigint language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token); d date; booked int; new_id bigint;
begin
  if p_day is null or p_day not in ('Today', 'Tomorrow') then raise exception 'You can reserve for today or tomorrow.'; end if;
  d := today() + case when p_day = 'Today' then 0 else 1 end;
  if not exists (select 1 from spaces where id = p_space) then raise exception 'That space does not exist.'; end if;
  if p_hours is null or p_hours not between 1 and 2 or p_hour is null or p_hour < 8 or p_hour + p_hours > 16 then
    raise exception 'Choose a time between 08:00 and 16:00.'; end if;

  -- one booking at a time, so two students cannot take the same slot together
  perform pg_advisory_xact_lock(hashtext('reserve_space'));

  select coalesce(sum(hours), 0) into booked from reservations where user_id = uid and day = d;
  if booked + p_hours > 2 then
    raise exception 'You can reserve up to 2 hours a day. Cancel a reservation to book another.'; end if;

  if exists (select 1 from reservations where space_id = p_space and day = d
             and start_hour < p_hour + p_hours and start_hour + hours > p_hour)
     or (d = today() and exists (select 1 from busy_slots where space_id = p_space
             and start_hour >= p_hour and start_hour < p_hour + p_hours)) then
    raise exception 'SLOT_TAKEN'; end if;

  insert into reservations (user_id, space_id, day, start_hour, hours)
  values (uid, p_space, d, p_hour, p_hours) returning id into new_id;
  return new_id;
end $$;

create or replace function cancel_reservation(p_token uuid, p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  delete from reservations where id = p_id and user_id = uid;
  if not found then raise exception 'That reservation was not found.'; end if;
end $$;

-- ------------------------------------------------------------ Books
create or replace function borrow_book(p_token uuid, p_book text) returns date
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token); due_on date := today() + 14;
begin
  perform 1 from users where id = uid for update;       -- one borrow at a time per user
  perform 1 from books where id = p_book for update;    -- and per book
  if not found then raise exception 'That book does not exist.'; end if;
  if exists (select 1 from loans where user_id = uid and book_id = p_book) then
    raise exception 'You have already borrowed this book.'; end if;
  if (select count(*) from loans where user_id = uid) >= 3 then
    raise exception 'You can borrow 3 books at once. Return one to borrow another.'; end if;
  if copies_free(p_book) < 1 then raise exception 'All copies are issued. Join the waitlist instead.'; end if;
  insert into loans (user_id, book_id, due) values (uid, p_book, due_on);
  delete from waitlist where user_id = uid and book_id = p_book;
  return due_on;
end $$;

create or replace function join_waitlist(p_token uuid, p_book text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  if not exists (select 1 from books where id = p_book) then raise exception 'That book does not exist.'; end if;
  if exists (select 1 from loans where user_id = uid and book_id = p_book) then
    raise exception 'You have already borrowed this book.'; end if;
  if copies_free(p_book) > 0 then raise exception 'A copy is available. You can borrow it now.'; end if;
  insert into waitlist (user_id, book_id) values (uid, p_book) on conflict do nothing;
end $$;

create or replace function leave_waitlist(p_token uuid, p_book text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  delete from waitlist where user_id = uid and book_id = p_book;
end $$;

create or replace function rate_book(p_token uuid, p_book text, p_stars int) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  if not exists (select 1 from books where id = p_book) then raise exception 'That book does not exist.'; end if;
  insert into ratings (user_id, book_id, stars) values (uid, p_book, p_stars)
  on conflict (user_id, book_id) do update set stars = excluded.stars;
end $$;

-- ------------------------------------------------------------ Settings and help
create or replace function save_setting(p_token uuid, p_key text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  if p_key = 'waitlist' then update users set notify_waitlist = p_on where id = uid;
  elsif p_key = 'due' then update users set notify_due = p_on where id = uid;
  else raise exception 'Unknown setting.'; end if;
end $$;

create or replace function send_report(p_token uuid, p_problem text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := current_user_id(p_token);
begin
  if char_length(trim(coalesce(p_problem, ''))) not between 10 and 300 then
    raise exception 'Please describe the problem in 10 to 300 characters.'; end if;
  insert into problem_reports (user_id, problem) values (uid, trim(p_problem));
end $$;

-- ------------------------------------------------------------ Mock data
insert into spaces (id, name, floor, type, feature, sort) values
  ('C1','Cubicle 1',1,'cubicle','Power outlet',1), ('C2','Cubicle 2',1,'cubicle','Power outlet',2),
  ('C3','Cubicle 3',1,'cubicle','Power outlet',3), ('C4','Cubicle 4',1,'cubicle','Power outlet',4),
  ('C5','Cubicle 5',1,'cubicle','',5),             ('C6','Cubicle 6',1,'cubicle','Power outlet',6),
  ('R1','Room R1',1,'room','Power outlet',7),      ('C7','Cubicle 7',2,'cubicle','Power outlet',8),
  ('C8','Cubicle 8',2,'cubicle','Power outlet',9), ('R2','Room R2',2,'room','Screen',10),
  ('R3','Room R3',2,'room','Screen',11);

insert into busy_slots (space_id, start_hour) values
  ('C1',12), ('C2',12), ('C3',11), ('C4',9), ('C4',12), ('C5',9), ('C5',10), ('C6',13),
  ('R1',10), ('R1',11), ('C7',9), ('C8',10), ('R2',11), ('R3',9);

insert into books (id, short, title, author, category, copies, out_elsewhere, others_waiting, rating, ratings, about, listed, sort) values
  ('db','DB','Fundamentals of Database Systems','Elmasri, Navathe','Computer Science',5,2,0,4.5,24,'A complete introduction to database design, SQL and the relational model.',true,1),
  ('dui','DUI','Designing the User Interface','Shneiderman et al.','Computer Science',3,3,1,4.3,18,'A practical guide to designing usable interfaces, covering the Eight Golden Rules, user research and evaluation.',true,2),
  ('os','OS','Operating System Concepts','Silberschatz et al.','Computer Science',4,0,0,4.4,31,'Processes, memory, storage and security in modern operating systems.',true,3),
  ('cn','CN','Computer Networking','Kurose, Ross','Computer Science',3,2,0,4.6,22,'A top-down approach to how the internet works.',true,4),
  ('ia','IA','Introduction to Algorithms','Cormen et al.','Computer Science',2,2,1,4.7,40,'The standard reference on algorithms and data structures.',false,5),
  ('id','ID','Interaction Design','Preece, Rogers, Sharp','Computer Science',2,0,0,4.2,11,'Beyond human-computer interaction: designing interactive products.',false,6),
  ('dmmt','DM','Don''t Make Me Think','Steve Krug','Computer Science',2,1,0,4.5,15,'A common-sense approach to web usability.',false,7),
  ('af','AF','About Face','Cooper et al.','Computer Science',1,0,0,4.1,8,'The essentials of interaction design.',false,8);

-- Puts the demo account back to its starting state (handy before recording).
-- Run in the SQL Editor:  select reset_demo();
create or replace function reset_demo() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid;
begin
  delete from users where email = 'f240546@cfd.nu.edu.pk';
  insert into users (name, email, password_hash)
  values ('Ayesha Malik', 'f240546@cfd.nu.edu.pk', crypt('library123', gen_salt('bf')))
  returning id into uid;
  insert into reservations (user_id, space_id, day, start_hour, hours)
  values (uid, 'C2', today(), 10, 1), (uid, 'R3', today() + 1, 13, 2);
  insert into loans (user_id, book_id, due) values (uid, 'db', today() + 2), (uid, 'os', today() + 8);
  insert into waitlist (user_id, book_id) values (uid, 'ia');
end $$;

-- ------------------------------------------------------------ Who may call what
revoke execute on function today(), current_user_id(uuid), new_session(uuid), copies_free(text), reset_demo()
  from public, anon, authenticated;
grant execute on function
  sign_up(text, text, text), log_in(text, text), log_out(uuid), get_data(uuid),
  reserve_space(uuid, text, text, int, int), cancel_reservation(uuid, bigint),
  borrow_book(uuid, text), join_waitlist(uuid, text), leave_waitlist(uuid, text),
  rate_book(uuid, text, int), save_setting(uuid, text, boolean), send_report(uuid, text)
  to anon, authenticated;

select reset_demo();
notify pgrst, 'reload schema';
