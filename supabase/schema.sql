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

-- เกมเงาแบบใหม่: โจทย์อิสระ (รูปอะไรก็ได้ + ตัวเลือกที่พิมพ์เอง) หรือโหมดทายเพื่อน (person_id)
alter table public.shadow_rounds alter column person_id drop not null;
alter table public.shadow_rounds add column if not exists prompt       text;
alter table public.shadow_rounds add column if not exists shadow_path  text;
alter table public.shadow_rounds add column if not exists photo_path   text;
alter table public.shadow_rounds add column if not exists voice_path   text;
alter table public.shadow_rounds add column if not exists extra_photos jsonb not null default '[]'::jsonb;
alter table public.shadow_rounds add column if not exists answer_text  text;
alter table public.shadow_rounds add column if not exists choices      jsonb not null default '[]'::jsonb;  -- ["โน้ตบุ๊ก","จอทีวี + คีย์บอร์ด",...]
alter table public.shadow_rounds add column if not exists correct      int   not null default 0;
alter table public.rounds add column if not exists choices       jsonb not null default '[]'::jsonb;
alter table public.rounds add column if not exists correct_index int;
alter table public.votes alter column target_person_id drop not null;
-- เกม 1 โหมด "ตัดคนชนะ": คนที่ได้อันดับ 1 ในรอบแบบตัด จะโหวตไม่ได้ในรอบแบบตัดถัด ๆ ไป
alter table public.rooms  add column if not exists elim_reset_at timestamptz;
alter table public.rounds add column if not exists elim boolean not null default false;
alter table public.rounds add column if not exists excluded jsonb not null default '[]'::jsonb;
alter table public.votes add column if not exists choice_index int;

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
-- โหวตเลือกโหมดเกม 1 (ผู้เล่นเป็นคนเลือก)
alter table public.rooms add column if not exists mode_vote_until timestamptz;   -- null = ไม่มีโหวตโหมดค้างอยู่
alter table public.rooms add column if not exists mode_vote_item  uuid;          -- คำถามที่แอดมินเลือกไว้ (ว่าง = สุ่ม)
create table if not exists public.mode_votes (
  room_id   uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.room_players(id) on delete cascade,
  elim      boolean not null,
  primary key (room_id, player_id)
);
alter table public.mode_votes    enable row level security;
-- สุ่มจับรางวัล (ผูกกับรายชื่อแท็บบุคคล + ห้องเกม)
alter table public.rooms add column if not exists draw_active boolean not null default false;
alter table public.people add column if not exists draw_label text;   -- ชื่อที่ขึ้นในวงล้อสุ่มรางวัล (เช่น ก-ฮ) ใช้แค่โหมดสุ่มรางวัล
create table if not exists public.draw_wins (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  drawn_by   uuid references public.room_players(id) on delete set null,   -- null = Host กดสุ่ม
  show_at    timestamptz not null,                                          -- ก่อนเวลานี้ผู้เล่นไม่เห็นว่าใครได้
  created_at timestamptz not null default now()
);
create index if not exists draw_wins_room on public.draw_wins(room_id, created_at);
alter table public.draw_wins     enable row level security;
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
   where v.round_id = rd.id and v.player_id = rp.id
     and case when jsonb_array_length(rd.choices) >= 2 then v.choice_index = rd.correct_index
              else v.target_person_id = rd.answer_person_id end;
end $$;

-- รายชื่อคนที่ถูกตัด: อันดับ 1 ของทุกรอบแบบตัดในห้องนี้ ที่เฉลยอันดับ 1 ไปแล้ว (หลังกดล้างรายชื่อครั้งล่าสุด)
create or replace function public._elim_excluded(p_room uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(distinct x), '[]'::jsonb)
    from public.rooms ro
    join public.rounds rr on rr.room_id = ro.id
    cross join lateral jsonb_array_elements(coalesce(rr.results->'tiers', '[]'::jsonb)) t
    cross join lateral jsonb_array_elements_text(t->'ids') x
   where ro.id = p_room and rr.game = 'most' and rr.elim and rr.closed_at is not null
     and not coalesce((rr.results->>'skipped')::boolean, false)
     and (t->>'place')::int = 1
     and jsonb_array_length(rr.reveal_steps) >= 2 * jsonb_array_length(rr.results->'tiers')   -- เฉลยอันดับ 1 แล้วเท่านั้น
     and now() >= (rr.reveal_steps->>(2 * jsonb_array_length(rr.results->'tiers') - 1))::timestamptz + interval '3.5 seconds'  -- นับถอยหลังจบแล้ว
     and (ro.elim_reset_at is null or rr.closed_at > ro.elim_reset_at);
$$;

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
  v_draw jsonb; dl record; v_turn uuid;
  steps int; n int; i int; place int; status text; show_at timestamptz; tease_at timestamptz; obj jsonb;
  v_my_vote uuid; v_my_choice int; v_custom boolean; res jsonb;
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
    select target_person_id, choice_index into v_my_vote, v_my_choice from public.votes where round_id = rd.id and player_id = me.id;
    v_custom := rd.game = 'shadow' and jsonb_array_length(rd.choices) >= 2;
    v_round := jsonb_build_object(
      'id', rd.id, 'game', rd.game, 'prompt', rd.prompt, 'time_limit', rd.time_limit,
      'started_at', rd.started_at, 'deadline', rd.deadline, 'closed', rd.closed_at is not null,
      'shadow_path', case when rd.game = 'shadow' then rd.shadow_path end,
      'votes_count', (select count(*) from public.votes where round_id = rd.id),
      'choices', case when v_custom then rd.choices end,        -- ตัวเลือก (ยังไม่บอกข้อถูก)
      'elim', rd.elim, 'excluded', case when rd.elim then rd.excluded end,
      'my_vote', v_my_vote, 'my_choice', v_my_choice);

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
            'correct_choice', case when v_custom then rd.correct_index end,
            'choice_counts', case when v_custom then (select jsonb_agg((select count(*) from public.votes v
                               where v.round_id = rd.id and v.choice_index = gs.k) order by gs.k)
                               from generate_series(0, jsonb_array_length(rd.choices) - 1) as gs(k)) end,
            'my_correct', case when v_custom then (case when v_my_choice is null then null else v_my_choice = rd.correct_index end)
                               when v_my_vote is null then null else v_my_vote = rd.answer_person_id end);
        end if;
      end if;
      v_round := v_round || jsonb_build_object('reveal', v_reveal);
    end if;
  end if;

  select * into me from public.room_players where id = me.id;  -- คะแนนล่าสุด

  -- สุ่มจับรางวัล: ผู้เล่นเห็นชื่อคนที่โดนสุ่มหลังวงล้อหยุด (show_at) เท่านั้น ส่วน Host เห็นก่อนเพื่อหมุนวงล้อให้ตรง
  if r.draw_active and r.phase = 'lobby' then
    select w.*, p.name, coalesce(nullif(btrim(p.draw_label), ''), p.name) as label, p.photo_path, p.extra_photos into dl
      from public.draw_wins w join public.people p on p.id = w.person_id
     where w.room_id = r.id order by w.created_at desc limit 1;
    v_turn := case when dl.id is not null and now() >= dl.show_at then dl.person_id end;   -- คนที่ได้ล่าสุด = คนกดสุ่มตาต่อไป
    v_draw := jsonb_build_object(
      'turn_person_id', v_turn,
      'turn_name', (select name from public.people where id = v_turn),
      'turn_online', exists (select 1 from public.room_players x where x.room_id = r.id and x.person_id = v_turn and x.last_seen > now() - interval '15 seconds'),
      'my_turn', v_turn is not null and me.person_id is not null and me.person_id = v_turn,
      'names', (select coalesce(jsonb_agg(coalesce(nullif(btrim(p.draw_label), ''), p.name) order by p.sort, p.name), '[]'::jsonb) from public.people p
                 where p.active and not exists (select 1 from public.draw_wins w where w.room_id = r.id and w.person_id = p.id and w.show_at <= now())),
      'left', (select count(*) from public.people p where p.active
                 and not exists (select 1 from public.draw_wins w where w.room_id = r.id and w.person_id = p.id)),
      'last', case when dl.id is null then null else jsonb_build_object(
                'id', dl.id, 'show_at', dl.show_at, 'revealed', now() >= dl.show_at,
                'by_host', dl.drawn_by is null,
                'by_name', (select display_name from public.room_players where id = dl.drawn_by))
              || case when now() >= dl.show_at or v_admin then jsonb_build_object(
                'person_id', dl.person_id, 'name', dl.name, 'label', dl.label, 'photo_path', dl.photo_path, 'extra_photos', coalesce(dl.extra_photos, '[]'::jsonb))
                 else '{}'::jsonb end end,
      'winners', (select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', p.name, 'person_id', p.id) order by w.created_at), '[]'::jsonb)
                    from public.draw_wins w join public.people p on p.id = w.person_id where w.room_id = r.id and w.show_at <= now()));
  end if;

  res := jsonb_build_object(
    'server_now', now(),
    'draw', v_draw,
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
    'mode_vote', case when r.mode_vote_until is null or r.phase <> 'lobby' then null else jsonb_build_object(
       'until', r.mode_vote_until,
       'normal', (select count(*) from public.mode_votes where room_id = r.id and not elim),
       'elim',   (select count(*) from public.mode_votes where room_id = r.id and elim),
       'mine',   (select mv.elim from public.mode_votes mv where mv.room_id = r.id and mv.player_id = me.id),
       'item',   case when public.is_admin() then r.mode_vote_item end) end,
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
      'elim_out', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb)
                   from public.people p where p.id::text in (select jsonb_array_elements_text(public._elim_excluded(r.id)))),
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

drop function if exists public.submit_vote(text, uuid, uuid);
-- p_target = เลือกคน (เกม 1 / โจทย์เงาแบบทายเพื่อน), p_choice = เลือกตัวเลือก (โจทย์เงาแบบตัวเลือก)
create or replace function public.submit_vote(p_code text, p_round_id uuid, p_target uuid default null, p_choice int default null) returns jsonb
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
  if rd.game = 'shadow' and jsonb_array_length(rd.choices) >= 2 then
    if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(rd.choices) then raise exception 'invalid_choice'; end if;
    insert into public.votes (round_id, player_id, choice_index) values (rd.id, me.id, p_choice) on conflict do nothing;
  else
    if not exists (select 1 from public.people where id = p_target and active) then
      raise exception 'invalid_target';
    end if;
    if rd.game = 'most' and me.person_id = p_target then raise exception 'no_self_vote'; end if;
    if rd.elim and rd.excluded ? p_target::text then raise exception 'excluded_target'; end if;
    insert into public.votes (round_id, player_id, target_person_id) values (rd.id, me.id, p_target) on conflict do nothing;
  end if;
  if not found then raise exception 'already_voted'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- ผู้เล่นโหวตเลือกโหมดเกม 1 (โหวตได้ครั้งเดียว เปลี่ยนไม่ได้)
create or replace function public.submit_mode_vote(p_code text, p_elim boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; me public.room_players;
begin
  r := public._find_room(p_code);
  select * into me from public.room_players where room_id = r.id and user_id = auth.uid();
  if me.id is null then raise exception 'not_joined'; end if;
  if p_elim is null then raise exception 'invalid_choice'; end if;
  if r.mode_vote_until is null or r.phase <> 'lobby' then raise exception 'voting_closed'; end if;
  if now() > r.mode_vote_until + interval '2 seconds' then raise exception 'time_up'; end if;
  insert into public.mode_votes (room_id, player_id, elim) values (r.id, me.id, p_elim) on conflict do nothing;
  if not found then raise exception 'already_voted'; end if;
  perform public._bump(r.id);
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

drop function if exists public.admin_start_round(text, text, uuid);
-- p_elim = true: เกม 1 แบบตัดคนชนะ
create or replace function public.admin_start_round(p_code text, p_game text, p_item uuid default null, p_elim boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; rd public.rounds; q public.questions; s record; v_item uuid := p_item;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  perform 1 from public.rooms where id = r.id for update;   -- กดรัวๆ ก็ไม่สุ่มได้ข้อซ้ำ
  -- ถ้ามีรอบที่ยังโหวตค้างอยู่ ให้ถือว่าข้าม
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  -- ไม่ระบุข้อ → เซิร์ฟเวอร์สุ่มข้อที่ยังไม่เคยเล่นในห้องนี้ (เทียบทั้ง id และข้อความ กันคำถามซ้ำที่พิมพ์ไว้สองที่)
  if v_item is null and p_game = 'most' then
    select qq.id into v_item from public.questions qq
     where qq.enabled
       and not exists (select 1 from public.rounds x where x.room_id = r.id and x.game = 'most'
                        and (x.question_id = qq.id or lower(btrim(x.prompt)) = lower(btrim(qq.text))))
     order by random() limit 1;
    if v_item is null then raise exception 'no_more_items'; end if;
  elsif v_item is null and p_game = 'shadow' then
    select sr.id into v_item from public.shadow_rounds sr
     where sr.enabled and sr.shadow_path is not null
       and (case when jsonb_array_length(sr.choices) >= 2 then sr.correct >= 0 and sr.correct < jsonb_array_length(sr.choices)
                 else sr.person_id is not null end)
       and not exists (select 1 from public.rounds x where x.room_id = r.id and x.shadow_round_id = sr.id)
     order by random() limit 1;
    if v_item is null then raise exception 'no_more_items'; end if;
  end if;
  if p_game = 'most' then
    select * into q from public.questions where id = v_item;
    if q.id is null then raise exception 'question_not_found'; end if;
    insert into public.rounds (room_id, game, question_id, prompt, time_limit, deadline, elim, excluded)
    values (r.id, 'most', q.id, q.text, q.time_limit, now() + make_interval(secs => q.time_limit),
            coalesce(p_elim, false), case when p_elim then public._elim_excluded(r.id) else '[]'::jsonb end)
    returning * into rd;
  elsif p_game = 'shadow' then
    select sr.*, p.name as p_name, p.shadow_path as p_shadow, p.photo_path as p_photo, p.voice_path as p_voice,
           p.extra_photos as p_extras into s
      from public.shadow_rounds sr left join public.people p on p.id = sr.person_id where sr.id = v_item;
    if s.id is null then raise exception 'shadow_not_found'; end if;
    if s.shadow_path is null then raise exception 'shadow_image_missing'; end if;
    if jsonb_array_length(s.choices) >= 2 then                         -- โจทย์แบบตัวเลือก
      if s.correct < 0 or s.correct >= jsonb_array_length(s.choices) then raise exception 'shadow_answer_missing'; end if;
    elsif s.person_id is null then raise exception 'shadow_answer_missing';   -- โหมดทายเพื่อนต้องมีคนเฉลย
    end if;
    insert into public.rounds (room_id, game, shadow_round_id, prompt, answer_person_id, answer_name,
                               shadow_path, photo_path, voice_path, extra_photos, choices, correct_index, time_limit, deadline)
    values (r.id, 'shadow', s.id,
            coalesce(nullif(btrim(s.prompt), ''), case when jsonb_array_length(s.choices) >= 2 then 'เงานี้คืออะไร?' else 'เงานี้คือใคร?' end),
            case when jsonb_array_length(s.choices) >= 2 then null else s.person_id end,
            case when jsonb_array_length(s.choices) >= 2 then coalesce(nullif(btrim(s.answer_text), ''), s.choices->>s.correct) else s.p_name end,
            s.shadow_path, s.photo_path, coalesce(s.voice_path, s.p_voice),   -- รูปของโจทย์เองเท่านั้น เสียงใช้ของเพื่อนได้
            coalesce(s.extra_photos, '[]'::jsonb),
            case when jsonb_array_length(s.choices) >= 2 then s.choices else '[]'::jsonb end,
            case when jsonb_array_length(s.choices) >= 2 then s.correct end,
            s.time_limit, now() + make_interval(secs => s.time_limit))
    returning * into rd;
  else
    raise exception 'invalid_game';
  end if;
  update public.rooms set phase = 'voting', current_round_id = rd.id, mode_vote_until = null, mode_vote_item = null, draw_active = false where id = r.id;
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
    select count(*) into v_correct from public.votes where round_id = rd.id
       and case when jsonb_array_length(rd.choices) >= 2 then choice_index = rd.correct_index
                else target_person_id = rd.answer_person_id end;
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
  update public.rooms set phase = p_phase, current_round_id = null, mode_vote_until = null, mode_vote_item = null, draw_active = false where id = r.id;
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

create or replace function public.admin_reset_elim(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.rooms set elim_reset_at = now() where id = r.id;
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
           active = coalesce((p->>'active')::boolean, true), sort = coalesce((p->>'sort')::int, 0),
           draw_label = case when p ? 'draw_label' then nullif(btrim(p->>'draw_label'), '') else draw_label end
     where id = (p->>'id')::uuid returning id into v_id;
    if v_id is null then raise exception 'not_found'; end if;
  end if;
  return v_id;
end $$;

-- ตั้งชื่อจับของขวัญทีละคน (ว่าง = ใช้ชื่อจริง)
create or replace function public.admin_set_draw_label(p_id uuid, p_label text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_admin();
  update public.people set draw_label = nullif(btrim(p_label), '') where id = p_id;
  if not found then raise exception 'not_found'; end if;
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
  -- รูปเงา/รูปเฉลย = ของโจทย์เองเท่านั้น (ไม่ดึงรูปจากแท็บบุคคล) ส่วนเสียงถ้าไม่ใส่ใช้เสียงประจำตัวของเพื่อนคนนั้น
  return (select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('person_name', p.name,
            'own_shadow_path', s.shadow_path, 'own_photo_path', s.photo_path, 'own_voice_path', s.voice_path,
            'shadow_path', s.shadow_path, 'photo_path', s.photo_path,
            'voice_path', coalesce(s.voice_path, p.voice_path))
            order by s.sort, s.created_at), '[]'::jsonb)
          from public.shadow_rounds s left join public.people p on p.id = s.person_id);
end $$;

create or replace function public.admin_save_shadow(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_admin();
  if nullif(p->>'id', '') is null then
    insert into public.shadow_rounds (person_id, time_limit, enabled, sort) values
      (nullif(p->>'person_id', '')::uuid, coalesce((p->>'time_limit')::int, 20), coalesce((p->>'enabled')::boolean, true),
       coalesce((p->>'sort')::int, (select coalesce(max(sort), 0) + 1 from public.shadow_rounds)))
    returning id into v_id;
  else
    v_id := (p->>'id')::uuid;
    if not exists (select 1 from public.shadow_rounds where id = v_id) then raise exception 'not_found'; end if;
  end if;
  update public.shadow_rounds set
    person_id    = case when p ? 'person_id' then nullif(p->>'person_id', '')::uuid else person_id end,
    time_limit   = coalesce((p->>'time_limit')::int, time_limit),
    enabled      = coalesce((p->>'enabled')::boolean, enabled),
    sort         = coalesce((p->>'sort')::int, sort),
    prompt       = case when p ? 'prompt' then nullif(btrim(p->>'prompt'), '') else prompt end,
    shadow_path  = case when p ? 'own_shadow_path' then nullif(p->>'own_shadow_path', '') else shadow_path end,
    photo_path   = case when p ? 'own_photo_path' then nullif(p->>'own_photo_path', '') else photo_path end,
    voice_path   = case when p ? 'own_voice_path' then nullif(p->>'own_voice_path', '') else voice_path end,
    extra_photos = coalesce(p->'extra_photos', extra_photos),
    answer_text  = case when p ? 'answer_text' then nullif(btrim(p->>'answer_text'), '') else answer_text end,
    choices      = coalesce(p->'choices', choices),
    correct      = coalesce((p->>'correct')::int, correct)
  where id = v_id;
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
-- เปิดให้ผู้เล่นโหวตเลือกโหมดเกม 1
create or replace function public.admin_start_mode_vote(p_code text, p_item uuid default null, p_seconds int default 15) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  if p_item is not null and not exists (select 1 from public.questions where id = p_item) then raise exception 'question_not_found'; end if;
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  delete from public.mode_votes where room_id = r.id;
  update public.rooms set phase = 'lobby', current_round_id = null, draw_active = false,
         mode_vote_until = now() + make_interval(secs => greatest(5, least(coalesce(p_seconds, 15), 60))),
         mode_vote_item = p_item
   where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- ปิดโหวตโหมด แล้วเริ่มเกม 1 ตามเสียงข้างมาก
-- เสมอ (รวมถึงไม่มีใครโหวต) → แจ้ง mode_tie ให้ Host เลือกเองผ่าน p_force
create or replace function public.admin_finish_mode_vote(p_code text, p_item uuid default null, p_force boolean default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; v_n int; v_e int; v_elim boolean; v_item uuid;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  if r.mode_vote_until is null or r.phase <> 'lobby' then raise exception 'no_mode_vote'; end if;
  select count(*) filter (where not elim), count(*) filter (where elim) into v_n, v_e
    from public.mode_votes where room_id = r.id;
  if p_force is not null then v_elim := p_force;
  elsif v_e > v_n then v_elim := true;
  elsif v_n > v_e then v_elim := false;
  else raise exception 'mode_tie';
  end if;
  v_item := coalesce(r.mode_vote_item, p_item);       -- ว่าง = ให้ admin_start_round สุ่มข้อที่ยังไม่เล่น
  perform public.admin_start_round(p_code, 'most', v_item, v_elim);
  return jsonb_build_object('ok', true, 'elim', v_elim, 'normal', v_n, 'elim_votes', v_e);
end $$;

create or replace function public.admin_cancel_mode_vote(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.rooms set mode_vote_until = null, mode_vote_item = null where id = r.id;
  delete from public.mode_votes where room_id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- ===== สุ่มจับรางวัล =====
create or replace function public.admin_start_draw(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.rounds set closed_at = now(), results = '{"skipped": true}'::jsonb
   where id = r.current_round_id and closed_at is null;
  update public.rooms set phase = 'lobby', current_round_id = null, mode_vote_until = null, mode_vote_item = null, draw_active = true
   where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_stop_draw(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  update public.rooms set draw_active = false where id = r.id;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- ล้างผู้โชคดีทั้งหมด (ทุกคนกลับมาลุ้นได้) หรือเอาคนล่าสุดออก (p_last_only) เช่น คนนั้นไม่อยู่
create or replace function public.admin_draw_reset(p_code text, p_last_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._require_admin();
  r := public._find_room(p_code, true);
  if p_last_only then
    delete from public.draw_wins where id = (select id from public.draw_wins where room_id = r.id order by created_at desc limit 1);
  else
    delete from public.draw_wins where room_id = r.id;
  end if;
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

-- กดสุ่ม: Host กดได้เสมอ / ผู้เล่นกดได้เฉพาะคนที่โดนสุ่มได้ล่าสุด (ตาของเขา)
-- เซิร์ฟเวอร์เป็นคนสุ่ม มือถือโกงผลไม่ได้ และเปิดเผยชื่อหลังวงล้อหมุนจบ 7 วินาที
create or replace function public.draw_spin(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.rooms; me public.room_players; last public.draw_wins; v_p uuid; v_admin boolean := public.is_admin();
begin
  r := public._find_room(p_code);
  select * into r from public.rooms where id = r.id for update;   -- กันกดพร้อมกันหลายเครื่อง
  if not r.draw_active or r.phase <> 'lobby' then raise exception 'draw_closed'; end if;
  select * into last from public.draw_wins where room_id = r.id order by created_at desc limit 1;
  if last.id is not null and now() < last.show_at then raise exception 'draw_busy'; end if;
  select * into me from public.room_players where room_id = r.id and user_id = auth.uid();
  if not v_admin then
    if me.id is null then raise exception 'not_joined'; end if;
    if last.id is null or me.person_id is distinct from last.person_id then raise exception 'not_your_turn'; end if;
  end if;
  select p.id into v_p from public.people p
   where p.active and not exists (select 1 from public.draw_wins w where w.room_id = r.id and w.person_id = p.id)
   order by random() limit 1;
  if v_p is null then raise exception 'draw_empty'; end if;
  insert into public.draw_wins (room_id, person_id, drawn_by, show_at)
  values (r.id, v_p, case when v_admin then null else me.id end, now() + interval '7 seconds');
  perform public._bump(r.id);
  return jsonb_build_object('ok', true);
end $$;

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
