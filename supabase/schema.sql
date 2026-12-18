-- =====================================================================
--  PARTY GAME — Supabase schema
--  วิธีใช้: เปิด Supabase Dashboard → SQL Editor → New query
--          วางไฟล์นี้ทั้งไฟล์ แล้วกด Run (รันซ้ำได้ ไม่พังของเดิม)
--
--  หลักความปลอดภัย:
--   • ทุกตารางเปิด RLS และไม่มี policy ให้ผู้เล่นอ่าน/เขียนตรง ๆ
--   • ทุกการกระทำต้องผ่านฟังก์ชัน (RPC) ที่ตรวจสิทธิ์เอง
--   • ฟังก์ชัน admin_* ตรวจว่าเป็นแอดมินจากตาราง admins
--   • ข้อมูลเฉลยถูกส่งออกจาก get_state() เมื่อถึงเวลาเฉลยจริงเท่านั้น
-- =====================================================================

-- ---------- ตาราง ----------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  id                  int primary key default 1 check (id = 1),
  default_max_players int  not null default 29 check (default_max_players between 1 and 200),
  shadow_points       int  not null default 100 check (shadow_points between 0 and 10000),
  sounds              jsonb not null default '{}'::jsonb,
  updated_at          timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
alter table public.settings add column if not exists stickers jsonb not null default '{}'::jsonb;  -- คลังสติกเกอร์มีม {win:[path], hype:[], wait:[], fail:[]}

create table if not exists public.people (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 40),
  photo_path  text,
  shadow_path text,
  voice_path  text,
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.people add column if not exists extra_photos jsonb not null default '[]'::jsonb;  -- รูปเพิ่มเติม (สลับโชว์ตอนเฉลย)

create table if not exists public.questions (
  id         uuid primary key default gen_random_uuid(),
  text       text not null check (length(btrim(text)) between 1 and 200),
  time_limit int  not null default 20 check (time_limit between 5 and 180),
  enabled    boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.shadow_rounds (
  id         uuid primary key default gen_random_uuid(),
  person_id  uuid not null references public.people(id) on delete cascade,
  time_limit int  not null default 20 check (time_limit between 5 and 180),
  enabled    boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null,
  phase            text not null default 'lobby'
                   check (phase in ('lobby','voting','closed','revealing','leaderboard','ended')),
  max_players      int  not null default 29 check (max_players between 1 and 200),
  current_round_id uuid,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);
create unique index if not exists rooms_code_active on public.rooms(code) where phase <> 'ended';

create table if not exists public.rounds (
  id               uuid primary key default gen_random_uuid(),
  room_id          uuid not null references public.rooms(id) on delete cascade,
  game             text not null check (game in ('most','shadow')),
  question_id      uuid references public.questions(id) on delete set null,
  shadow_round_id  uuid references public.shadow_rounds(id) on delete set null,
  prompt           text not null,
  answer_person_id uuid references public.people(id) on delete set null,
  answer_name      text,
  shadow_path      text,
  photo_path       text,
  voice_path       text,
  time_limit       int not null,
  started_at       timestamptz not null default now(),
  deadline         timestamptz not null,
  closed_at        timestamptz,
  results          jsonb,
  reveal_steps     jsonb not null default '[]'::jsonb,
  created_at       timestamptz not null default now()
);
create index if not exists rounds_room on public.rounds(room_id);

alter table public.rounds add column if not exists extra_photos jsonb not null default '[]'::jsonb;

do $$ begin
  alter table public.rooms add constraint rooms_round_fk
    foreign key (current_round_id) references public.rounds(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists public.room_players (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms(id) on delete cascade,
  user_id      uuid not null,
  display_name text not null,
  person_id    uuid references public.people(id) on delete set null,
  score        int  not null default 0,
  joined_at    timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  unique (room_id, user_id)
);
create unique index if not exists room_players_person on public.room_players(room_id, person_id) where person_id is not null;

create table if not exists public.votes (
  round_id         uuid not null references public.rounds(id) on delete cascade,
  player_id        uuid not null references public.room_players(id) on delete cascade,
  target_person_id uuid not null references public.people(id) on delete cascade,
  created_at       timestamptz not null default now(),
  primary key (round_id, player_id)          -- 1 คน โหวตได้ 1 ครั้งต่อ 1 ข้อ
);

-- ตารางสัญญาณ Realtime: ไม่มีข้อมูลลับ มีแค่เลข version ที่ขยับเมื่อสถานะห้องเปลี่ยน
create table if not exists public.room_signals (
  room_id    uuid primary key references public.rooms(id) on delete cascade,
  version    bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.admins        enable row level security;
alter table public.settings      enable row level security;
alter table public.people        enable row level security;
alter table public.questions     enable row level security;
alter table public.shadow_rounds enable row level security;
alter table public.rooms         enable row level security;
alter table public.rounds        enable row level security;
alter table public.room_players  enable row level security;
alter table public.votes         enable row level security;
alter table public.room_signals  enable row level security;

drop policy if exists "signals readable" on public.room_signals;
create policy "signals readable" on public.room_signals for select to authenticated using (true);

-- ---------- ตัวช่วยภายใน ----------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public._require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin' using errcode = '42501'; end if;
end $$;

create or replace function public._bump(p_room uuid) returns void
language sql security definer set search_path = public as $$
  insert into public.room_signals (room_id, version, updated_at) values (p_room, 1, now())
  on conflict (room_id) do update set version = public.room_signals.version + 1, updated_at = now();
$$;

create or replace function public._find_room(p_code text, p_lock boolean default false) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  if p_lock then
    select * into r from public.rooms where code = btrim(p_code) and phase <> 'ended' for update;
  else
    select * into r from public.rooms where code = btrim(p_code)
      order by (phase = 'ended'), created_at desc limit 1;
  end if;
  if r.id is null then raise exception 'room_not_found'; end if;
  return r;
end $$;

-- คะแนนเกมเงา: ให้คะแนนครั้งเดียวเมื่อถึงเวลาเฉลยจริง (กันข้อมูลรั่วก่อนเฉลย)
create or replace function public._apply_shadow_points(p_round uuid) returns void
language plpgsql security definer set search_path = public as $$
declare rd public.rounds; pts int;
begin
  update public.rounds set results = coalesce(results, '{}'::jsonb) || '{"points_applied": true}'::jsonb
   where id = p_round and game = 'shadow' and closed_at is not null
     and jsonb_array_length(reveal_steps) >= 1
     and now() >= (reveal_steps->>0)::timestamptz + interval '3 seconds'
     and coalesce((results->>'points_applied')::boolean, false) = false
  returning * into rd;
  if rd.id is null then return; end if;
  select shadow_points into pts from public.settings where id = 1;
  update public.room_players rp set score = rp.score + coalesce(pts, 100)
    from public.votes v
   where v.round_id = rd.id and v.player_id = rp.id and v.target_person_id = rd.answer_person_id;
end $$;

-- =====================================================================
--  ฟังก์ชันสำหรับทุกคน (ผู้เล่น / จอหลัก)
-- =====================================================================
create or replace function public.whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('user_id', auth.uid(), 'is_admin', public.is_admin());
$$;

create or replace function public.get_state(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r public.rooms; me public.room_players; rd public.rounds;
  v_admin boolean := public.is_admin();
  v_round jsonb; v_reveal jsonb; v_tiers jsonb := '[]'::jsonb; t jsonb;
  steps int; n int; i int; place int; status text; show_at timestamptz; tease_at timestamptz; obj jsonb;
  v_my_vote uuid; res jsonb;
begin
  r := public._find_room(p_code);
  if r.current_round_id is not null then
    select * into rd from public.rounds where id = r.current_round_id;
    if rd.game = 'shadow' then perform public._apply_shadow_points(rd.id); end if;
  end if;

  select * into me from public.room_players where room_id = r.id and user_id = auth.uid();
  if me.id is not null and me.last_seen < now() - interval '3 seconds' then
    update public.room_players set last_seen = now() where id = me.id;
  end if;

  if rd.id is not null then
    select target_person_id into v_my_vote from public.votes where round_id = rd.id and player_id = me.id;
    v_round := jsonb_build_object(
      'id', rd.id, 'game', rd.game, 'prompt', rd.prompt, 'time_limit', rd.time_limit,
      'started_at', rd.started_at, 'deadline', rd.deadline, 'closed', rd.closed_at is not null,
      'shadow_path', case when rd.game = 'shadow' then rd.shadow_path end,
      'votes_count', (select count(*) from public.votes where round_id = rd.id),
      'my_vote', v_my_vote);

    if rd.closed_at is not null and not coalesce((rd.results->>'skipped')::boolean, false) then
      steps := jsonb_array_length(rd.reveal_steps);
      if rd.game = 'most' then
        n := jsonb_array_length(coalesce(rd.results->'tiers', '[]'::jsonb));
        for i in 0 .. n - 1 loop
          t := rd.results->'tiers'->i;
          place := (t->>'place')::int;
          tease_at := null; show_at := null;
          if steps <= 2 * i then status := 'hidden';
          elsif steps = 2 * i + 1 then
            status := 'tease'; tease_at := (rd.reveal_steps->>(2 * i))::timestamptz;
          else
            tease_at := (rd.reveal_steps->>(2 * i))::timestamptz;
            show_at := (rd.reveal_steps->>(2 * i + 1))::timestamptz
                       + case when place = 1 then interval '3.5 seconds' else interval '0 seconds' end;
            status := case when now() < show_at then 'countdown' else 'shown' end;
          end if;
          obj := jsonb_build_object('place', place, 'size', jsonb_array_length(t->'ids'),
                                    'status', status, 'tease_at', tease_at, 'show_at', show_at);
          if status = 'shown' then
            obj := obj || jsonb_build_object('votes', (t->>'votes')::int,
              'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                           'photo_path', p.photo_path, 'voice_path', p.voice_path, 'extra_photos', p.extra_photos) order by p.name), '[]'::jsonb)
                         from public.people p where p.id::text in (select jsonb_array_elements_text(t->'ids'))));
          end if;
          v_tiers := v_tiers || jsonb_build_array(obj);
        end loop;
        -- ขั้นสุดท้าย (2n+1) = หน้าสรุปโพเดียม ให้ Host กดเองหลังฉลองอันดับ 1 เสร็จ
        v_reveal := jsonb_build_object('kind', 'most', 'step', steps,
                                       'total_steps', case when n > 0 then 2 * n + 1 else 0 end,
                                       'podium', n > 0 and steps >= 2 * n + 1,
                                       'no_votes', n = 0, 'tiers', v_tiers,
                                       'total_votes', coalesce((rd.results->>'total_votes')::int, 0));
      else
        if steps = 0 then status := 'hidden';
        else
          show_at := (rd.reveal_steps->>0)::timestamptz + interval '3 seconds';
          status := case when now() < show_at then 'countdown' else 'shown' end;
        end if;
        v_reveal := jsonb_build_object('kind', 'shadow', 'step', steps, 'total_steps', 1,
                                       'status', status, 'show_at', show_at,
                                       'total_votes', coalesce((rd.results->>'total_votes')::int, 0));
        if status = 'shown' then
          v_reveal := v_reveal || jsonb_build_object(
            'answer', jsonb_build_object('id', rd.answer_person_id, 'name', rd.answer_name,
                                         'photo_path', rd.photo_path, 'voice_path', rd.voice_path,
                                         'extra_photos', rd.extra_photos),
            'correct_count', coalesce((rd.results->>'correct_count')::int, 0),
            'my_correct', case when v_my_vote is null then null else v_my_vote = rd.answer_person_id end);
        end if;
      end if;
      v_round := v_round || jsonb_build_object('reveal', v_reveal);
    end if;
  end if;

  select * into me from public.room_players where id = me.id;  -- คะแนนล่าสุด

  res := jsonb_build_object(
    'server_now', now(),
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'phase', r.phase, 'max_players', r.max_players),
    'me', case when me.id is null then null else jsonb_build_object(
            'id', me.id, 'name', me.display_name, 'person_id', me.person_id, 'score', me.score,
            'rank', (select count(*) + 1 from public.room_players x where x.room_id = r.id and x.score > me.score)) end,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', display_name, 'person_id', person_id,
                  'online', last_seen > now() - interval '15 seconds') order by joined_at), '[]'::jsonb)
                from public.room_players where room_id = r.id),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                  'taken', exists (select 1 from public.room_players x where x.room_id = r.id and x.person_id = p.id))
                  order by p.sort, p.name), '[]'::jsonb)
               from public.people p where p.active),
    'round', v_round,
    'stickers', (select stickers from public.settings where id = 1),
    'leaderboard', case when r.phase in ('leaderboard', 'ended') then
       (select coalesce(jsonb_agg(jsonb_build_object('name', display_name, 'score', score) order by score desc, display_name), '[]'::jsonb)
          from (select display_name, score from public.room_players where room_id = r.id
                order by score desc, display_name limit 10) top) end);

  if v_admin then
    res := res || jsonb_build_object('admin', jsonb_build_object(
      'sounds', (select sounds from public.settings where id = 1),
      -- จอหลักโหลดรูป/เสียงทุกคนไว้ล่วงหน้า เฉลยแล้วรูปกับเสียงจะขึ้นพร้อมกันทันที (ส่งให้แอดมินเท่านั้น)
      'media', (select coalesce(jsonb_agg(jsonb_build_object('photo_path', photo_path, 'voice_path', voice_path, 'extra_photos', extra_photos)), '[]'::jsonb)
                from public.people where active),
      'voters', case when rd.id is null then '[]'::jsonb else
                (select coalesce(jsonb_agg(player_id), '[]'::jsonb) from public.votes where round_id = rd.id) end,
      'scores', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'score', score)), '[]'::jsonb)
                 from public.room_players where room_id = r.id),
      'played_questions', (select coalesce(jsonb_agg(distinct question_id), '[]'::jsonb) from public.rounds
                           where room_id = r.id and question_id is not null and closed_at is not null
                             and not coalesce((results->>'skipped')::boolean, false)),
      'played_shadows', (select coalesce(jsonb_agg(distinct shadow_round_id), '[]'::jsonb) from public.rounds
                         where room_id = r.id and shadow_round_id is not null and closed_at is not null
                           and not coalesce((results->>'skipped')::boolean, false))));
  end if;
  return res;
end $$;

create or replace function public.join_room(p_code text, p_person_id uuid default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rooms; me public.room_players; v_name text; v_count int;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  r := public._find_room(p_code, true);              -- ล็อกห้อง กันคนเข้าพร้อมกันเกินจำนวน
  if p_person_id is not null then
    select name into v_name from public.people where id = p_person_id and active;
    if v_name is null then raise exception 'person_not_found'; end if;
    if exists (select 1 from public.room_players where room_id = r.id and person_id = p_person_id
               and user_id <> auth.uid()) then
      raise exception 'person_taken';
    end if;
  else
    v_name := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 24);
    if v_name = '' then raise exception 'name_required'; end if;
    if exists (select 1 from public.people where active and lower(name) = lower(v_name)) then
      raise exception 'name_in_roster';
    end if;
    if exists (select 1 from public.room_players where room_id = r.id and lower(display_name) = lower(v_name)
               and user_id <> auth.uid()) then
      raise exception 'name_taken';
    end if;
  end if;

  select * into me from public.room_players where room_id = r.id and user_id = auth.uid();
  if me.id is not null then
    update public.room_players set person_id = p_person_id, display_name = v_name, last_seen = now()
     where id = me.id returning * into me;
  else
    select count(*) into v_count from public.room_players where room_id = r.id;
    if v_count >= r.max_players then raise exception 'room_full'; end if;
    insert into public.room_players (room_id, user_id, display_name, person_id)
    values (r.id, auth.uid(), v_name, p_person_id) returning * into me;
  end if;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true, 'player_id', me.id, 'name', me.display_name);
end $$;

create or replace function public.leave_room(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  r := public._find_room(p_code);
  delete from public.room_players where room_id = r.id and user_id = auth.uid();
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.submit_vote(p_code text, p_round_id uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; me public.room_players; rd public.rounds;
begin
  r := public._find_room(p_code);
  select * into me from public.room_players where room_id = r.id and user_id = auth.uid();
  if me.id is null then raise exception 'not_joined'; end if;
  select * into rd from public.rounds where id = p_round_id and room_id = r.id for share;  -- กันชนกับการปิดโหวต
  if rd.id is null or rd.closed_at is not null or r.current_round_id is distinct from rd.id then
    raise exception 'voting_closed';
  end if;
  if now() > rd.deadline + interval '2 seconds' then raise exception 'time_up'; end if;
  if not exists (select 1 from public.people where id = p_target and active) then
    raise exception 'invalid_target';
  end if;
  if rd.game = 'most' and me.person_id = p_target then raise exception 'no_self_vote'; end if;
  insert into public.votes (round_id, player_id, target_person_id) values (rd.id, me.id, p_target)
  on conflict do nothing;
  if not found then raise exception 'already_voted'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
--  ฟังก์ชันควบคุมเกม (แอดมินเท่านั้น)
-- =====================================================================
create or replace function public.admin_create_room(p_max int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_code text; v_max int; r public.rooms; tries int := 0;
begin
  perform public._require_admin();
  select coalesce(p_max, default_max_players) into v_max from public.settings where id = 1;
  loop
    v_code := lpad(floor(random() * 10000)::int::text, 4, '0');
    exit when not exists (select 1 from public.rooms where code = v_code and phase <> 'ended');
    tries := tries + 1;
    if tries > 50 then raise exception 'no_code_available'; end if;
  end loop;
  insert into public.rooms (code, max_players) values (v_code, v_max) returning * into r;
  perform public._bump(r.id);
  return jsonb_build_object('code', r.code, 'id', r.id);
end $$;

create or replace function public.admin_list_rooms() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'phase', phase, 'max_players', max_players,
            'created_at', created_at,
            'players', (select count(*) from public.room_players p where p.room_id = r.id)) order by created_at desc), '[]'::jsonb)
          from (select * from public.rooms order by created_at desc limit 30) r);
end $$;

create or replace function public.admin_set_max_players(p_code text, p_max int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  if p_max is null or p_max < 1 or p_max > 200 then raise exception 'invalid_max'; end if;
  r := public._find_room(p_code, true);
  update public.rooms set max_players = p_max where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_start_round(p_code text, p_game text, p_item uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; rd public.rounds; q public.questions; s record;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  -- ถ้ามีรอบที่ยังโหวตค้างอยู่ ให้ถือว่าข้าม
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  if p_game = 'most' then
    select * into q from public.questions where id = p_item;
    if q.id is null then raise exception 'question_not_found'; end if;
    insert into public.rounds (room_id, game, question_id, prompt, time_limit, deadline)
    values (r.id, 'most', q.id, q.text, q.time_limit, now() + make_interval(secs => q.time_limit))
    returning * into rd;
  elsif p_game = 'shadow' then
    select sr.id, sr.time_limit, p.id as person_id, p.name, p.shadow_path, p.photo_path, p.voice_path, p.extra_photos into s
      from public.shadow_rounds sr join public.people p on p.id = sr.person_id where sr.id = p_item;
    if s.id is null then raise exception 'shadow_not_found'; end if;
    if s.shadow_path is null then raise exception 'shadow_image_missing'; end if;
    insert into public.rounds (room_id, game, shadow_round_id, prompt, answer_person_id, answer_name,
                               shadow_path, photo_path, voice_path, extra_photos, time_limit, deadline)
    values (r.id, 'shadow', s.id, 'เงานี้คือใคร?', s.person_id, s.name, s.shadow_path, s.photo_path,
            s.voice_path, coalesce(s.extra_photos, '[]'::jsonb), s.time_limit, now() + make_interval(secs => s.time_limit))
    returning * into rd;
  else
    raise exception 'invalid_game';
  end if;
  update public.rooms set phase = 'voting', current_round_id = rd.id where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true, 'round_id', rd.id);
end $$;

create or replace function public.admin_close_round(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; rd public.rounds; v_tiers jsonb; v_total int; v_correct int;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  if r.phase <> 'voting' then return jsonb_build_object('ok', true, 'already', true); end if;
  select * into rd from public.rounds where id = r.current_round_id for update;
  select count(*) into v_total from public.votes where round_id = rd.id;
  if rd.game = 'most' then
    with c as (select target_person_id as pid, count(*) as v from public.votes where round_id = rd.id group by 1),
         rk as (select pid, v, dense_rank() over (order by v desc) as place from c),  -- เสมอกันอยู่อันดับเดียวกัน แล้วอันดับถัดไปต่อเลย (1,2,2,3)
         g as (select place, max(v) as votes, jsonb_agg(pid order by pid) as ids from rk where place <= 3 group by place)
    select coalesce(jsonb_agg(jsonb_build_object('place', place, 'votes', votes, 'ids', ids) order by place desc), '[]'::jsonb)
      into v_tiers from g;
    update public.rounds set closed_at = now(), reveal_steps = '[]'::jsonb,
           results = jsonb_build_object('tiers', v_tiers, 'total_votes', v_total)
     where id = rd.id;
  else
    select count(*) into v_correct from public.votes where round_id = rd.id and target_person_id = rd.answer_person_id;
    update public.rounds set closed_at = now(), reveal_steps = '[]'::jsonb,
           results = jsonb_build_object('total_votes', v_total, 'correct_count', v_correct, 'points_applied', false)
     where id = rd.id;
  end if;
  update public.rooms set phase = 'closed' where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reveal_next(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; rd public.rounds; total int; steps int; n int; last_at timestamptz;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  if r.phase not in ('closed', 'revealing') then raise exception 'not_ready'; end if;
  select * into rd from public.rounds where id = r.current_round_id for update;
  n := jsonb_array_length(coalesce(rd.results->'tiers', '[]'::jsonb));
  total := case when rd.game = 'most' then (case when n > 0 then 2 * n + 1 else 0 end) else 1 end;
  steps := jsonb_array_length(rd.reveal_steps);
  if steps > 0 then
    last_at := (rd.reveal_steps->>(steps - 1))::timestamptz;
    if now() - last_at < interval '600 milliseconds'                  -- กันกดเบิ้ล
       or (rd.game = 'most' and steps = 2 * n and now() < last_at + interval '3.5 seconds') then  -- อย่าข้ามตอนนับถอยหลังอันดับ 1
      return jsonb_build_object('ok', true, 'ignored', true, 'step', steps, 'total', total);
    end if;
  end if;
  if steps < total then
    update public.rounds set reveal_steps = reveal_steps || jsonb_build_array(now()) where id = rd.id;
    steps := steps + 1;
  end if;
  update public.rooms set phase = 'revealing' where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true, 'step', steps, 'total', total);
end $$;

create or replace function public.admin_skip_round(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  update public.rooms set phase = 'lobby', current_round_id = null where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_set_phase(p_code text, p_phase text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  if p_phase not in ('lobby', 'leaderboard', 'ended') then raise exception 'invalid_phase'; end if;
  r := public._find_room(p_code, true);
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  update public.rooms set phase = p_phase, current_round_id = null where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- เปิดห้องที่จบไปแล้วกลับมาเล่นต่อ (รหัสห้องเดิม ผู้เล่นเดิม มือถือเด้งกลับหน้ารอเอง)
create or replace function public.admin_reopen_room(p_code text, p_reset_scores boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  if exists (select 1 from public.rooms where code = btrim(p_code) and phase <> 'ended') then
    return jsonb_build_object('ok', true, 'already_open', true);
  end if;
  select * into r from public.rooms where code = btrim(p_code) and phase = 'ended'
   order by created_at desc limit 1 for update;
  if r.id is null then raise exception 'room_not_found'; end if;
  update public.rooms set phase = 'lobby', current_round_id = null where id = r.id;
  if p_reset_scores then update public.room_players set score = 0 where room_id = r.id; end if;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_reset_scores(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.room_players set score = 0 where room_id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- ลบห้องทิ้งถาวร (ผู้เล่น โหวต และรอบทั้งหมดของห้องนี้หายไปด้วย)
create or replace function public.admin_delete_room(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  select * into r from public.rooms where code = btrim(p_code)
   order by (phase = 'ended'), created_at desc limit 1 for update;
  if r.id is null then raise exception 'room_not_found'; end if;
  update public.rooms set current_round_id = null where id = r.id;
  delete from public.rooms where id = r.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_kick(p_code text, p_player uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  delete from public.room_players where id = p_player and room_id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
--  ฟังก์ชันจัดการข้อมูล (แอดมินเท่านั้น)
-- =====================================================================
create or replace function public.admin_list_people() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(to_jsonb(p) order by p.sort, p.name), '[]'::jsonb) from public.people p);
end $$;

create or replace function public.admin_save_person(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_admin();
  if nullif(p->>'id', '') is null then
    insert into public.people (name, photo_path, shadow_path, voice_path, extra_photos, active, sort)
    values (btrim(p->>'name'), nullif(p->>'photo_path', ''), nullif(p->>'shadow_path', ''), nullif(p->>'voice_path', ''),
            coalesce(p->'extra_photos', '[]'::jsonb), coalesce((p->>'active')::boolean, true), coalesce((p->>'sort')::int, 0))
    returning id into v_id;
  else
    update public.people set name = btrim(p->>'name'), photo_path = nullif(p->>'photo_path', ''),
           shadow_path = nullif(p->>'shadow_path', ''), voice_path = nullif(p->>'voice_path', ''),
           extra_photos = coalesce(p->'extra_photos', extra_photos),
           active = coalesce((p->>'active')::boolean, true), sort = coalesce((p->>'sort')::int, 0)
     where id = (p->>'id')::uuid returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_person(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  delete from public.people where id = p_id;
end $$;

create or replace function public.admin_list_questions() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(to_jsonb(q) order by q.sort, q.created_at), '[]'::jsonb) from public.questions q);
end $$;

create or replace function public.admin_save_question(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_admin();
  if nullif(p->>'id', '') is null then
    insert into public.questions (text, time_limit, enabled, sort)
    values (btrim(p->>'text'), coalesce((p->>'time_limit')::int, 20), coalesce((p->>'enabled')::boolean, true),
            coalesce((p->>'sort')::int, (select coalesce(max(sort), 0) + 1 from public.questions)))
    returning id into v_id;
  else
    update public.questions set text = btrim(p->>'text'), time_limit = coalesce((p->>'time_limit')::int, 20),
           enabled = coalesce((p->>'enabled')::boolean, true), sort = coalesce((p->>'sort')::int, sort)
     where id = (p->>'id')::uuid returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_question(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  delete from public.questions where id = p_id;
end $$;

create or replace function public.admin_list_shadows() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('person_name', p.name,
            'shadow_path', p.shadow_path, 'photo_path', p.photo_path, 'voice_path', p.voice_path)
            order by s.sort, s.created_at), '[]'::jsonb)
          from public.shadow_rounds s join public.people p on p.id = s.person_id);
end $$;

create or replace function public.admin_save_shadow(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_admin();
  if nullif(p->>'id', '') is null then
    insert into public.shadow_rounds (person_id, time_limit, enabled, sort)
    values ((p->>'person_id')::uuid, coalesce((p->>'time_limit')::int, 20), coalesce((p->>'enabled')::boolean, true),
            coalesce((p->>'sort')::int, (select coalesce(max(sort), 0) + 1 from public.shadow_rounds)))
    returning id into v_id;
  else
    update public.shadow_rounds set person_id = (p->>'person_id')::uuid,
           time_limit = coalesce((p->>'time_limit')::int, 20), enabled = coalesce((p->>'enabled')::boolean, true),
           sort = coalesce((p->>'sort')::int, sort)
     where id = (p->>'id')::uuid returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.admin_delete_shadow(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  delete from public.shadow_rounds where id = p_id;
end $$;

create or replace function public.admin_get_settings() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  return (select to_jsonb(s) from public.settings s where id = 1);
end $$;

create or replace function public.admin_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update public.settings set
    default_max_players = coalesce((p->>'default_max_players')::int, default_max_players),
    shadow_points       = coalesce((p->>'shadow_points')::int, shadow_points),
    sounds              = coalesce(p->'sounds', sounds),
    stickers            = coalesce(p->'stickers', stickers),
    updated_at          = now()
  where id = 1;
end $$;

-- =====================================================================
--  สิทธิ์การเข้าถึง
-- =====================================================================
revoke all on all tables in schema public from anon, authenticated;
grant select on public.room_signals to authenticated;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop  -- ไม่ยุ่งกับฟังก์ชันของ extension
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if left(f.proname, 1) <> '_' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- =====================================================================
--  Realtime: ส่งสัญญาณเมื่อสถานะห้องเปลี่ยน
-- =====================================================================
do $$ begin
  alter publication supabase_realtime add table public.room_signals;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- =====================================================================
--  Storage: ที่เก็บรูปและเสียง (อ่านได้ทุกคนผ่านลิงก์ / อัปโหลดได้เฉพาะแอดมิน)
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760,
        array['image/png','image/jpeg','image/webp','image/gif','audio/mpeg','audio/mp3','audio/wav','audio/x-wav','audio/wave','audio/ogg','audio/mp4','audio/x-m4a','audio/aac'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "media admin select" on storage.objects;
drop policy if exists "media admin insert" on storage.objects;
drop policy if exists "media admin update" on storage.objects;
drop policy if exists "media admin delete" on storage.objects;
create policy "media admin select" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy "media admin insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
create policy "media admin update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy "media admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());

-- =====================================================================
--  คำถามตัวอย่าง (ใส่ครั้งแรกเท่านั้น)
-- =====================================================================
insert into public.questions (text, sort)
select t, row_number() over () from unnest(array[
  'ใครตัวแม่ที่สุดในห้อง?',
  'ใครมีความลับเยอะที่สุด?',
  'ใครมีโอกาสเป็นเศรษฐีคนแรก?',
  'ใครน่าจะหายไปจากกลุ่มโดยไม่บอกใคร?',
  'ใครมีโอกาสแต่งงานก่อนเพื่อน?',
  'ใครตลกที่สุดในห้อง?',
  'ใครเรียนเก่งที่สุดในห้อง?',
  'ใครกินจุที่สุดในห้อง?'
]) as t
where not exists (select 1 from public.questions);

-- ให้ API ของ Supabase รู้จักฟังก์ชันใหม่ทันที
notify pgrst, 'reload schema';
