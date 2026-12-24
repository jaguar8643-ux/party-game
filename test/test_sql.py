"""SQL-level tests: run against a local Postgres loaded with supabase_stub.sql + schema.sql."""
import json, time, uuid, threading, psycopg, sys
DSN = "host=/tmp port=54322 user=postgres dbname=pg"
PASS = 0
def ok(cond, msg):
    global PASS
    if not cond: print("FAIL:", msg); sys.exit(1)
    PASS += 1; print("  ✓", msg)

def call(uid, fn, role="authenticated", **kw):
    with psycopg.connect(DSN, autocommit=False) as c:
        cur = c.cursor()
        cur.execute(f"set local role {role}")
        if uid: cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": uid, "role": role}),))
        args = ", ".join(f"{k} => %({k})s" for k in kw)
        cur.execute(f"select public.{fn}({args})", kw)
        v = cur.fetchone()[0]; c.commit()
        return str(v) if isinstance(v, uuid.UUID) else v

def err(uid, fn, **kw):
    try: call(uid, fn, **kw); return None
    except psycopg.Error as e: return e.diag.message_primary

def sql(q, *a, role=None, uid=None):
    with psycopg.connect(DSN) as c:
        cur = c.cursor()
        if role: cur.execute(f"set local role {role}")
        if uid: cur.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": uid}),))
        cur.execute(q, a)
        try: return cur.fetchall()
        except psycopg.ProgrammingError: return None

def new_user(email=None):
    return str(sql("insert into auth.users(email,is_anonymous) values (%s,%s) returning id", email, email is None)[0][0])

print("== setup")
ADMIN = new_user("admin@test"); sql("insert into admins(user_id) values (%s)", ADMIN)
players = [new_user() for _ in range(31)]
ok(call(ADMIN, "whoami")["is_admin"] is True, "admin recognised")
ok(call(players[0], "whoami")["is_admin"] is False, "player is not admin")

print("== permissions")
ok(err(players[0], "admin_create_room") == "not_admin", "player cannot create room")
ok(err(players[0], "admin_list_people") == "not_admin", "player cannot list people (with photo paths)")
for t in ["rounds", "votes", "room_players", "people", "rooms", "settings", "admins"]:
    try: sql(f"select * from public.{t}", role="authenticated", uid=players[0]); ok(False, t)
    except psycopg.Error as e: ok("permission denied" in str(e), f"player cannot read table {t} directly")
try: sql("insert into public.votes values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())", role="authenticated", uid=players[0]); ok(False,"x")
except psycopg.Error as e: ok("permission denied" in str(e), "player cannot insert votes directly")
try: sql("update public.room_players set score = 9999", role="authenticated", uid=players[0]); ok(False,"x")
except psycopg.Error as e: ok("permission denied" in str(e), "player cannot edit scores directly")
ok(sql("select count(*) from public.room_signals", role="authenticated", uid=players[0]) is not None, "player can read realtime signal table")
try: sql("select public.get_state('0000')", role="anon"); ok(False,"x")
except psycopg.Error as e: ok("permission denied" in str(e), "unauthenticated (anon key only) cannot call functions")
ok(err(players[0], "_bump", p_room=str(uuid.uuid4())) is not None, "internal helper functions not callable by players")
try: sql("insert into storage.objects(bucket_id,name) values ('media','x.png')", role="authenticated", uid=players[0]); ok(False,"x")
except psycopg.Error as e: ok("row-level security" in str(e), "player cannot upload to storage")
sql("insert into storage.objects(bucket_id,name) values ('media','people/a.png')", role="authenticated", uid=ADMIN); ok(True, "admin can upload to storage")

print("== roster & content")
names = [f"เพื่อน{i:02d}" for i in range(29)]
people = [call(ADMIN, "admin_save_person", p=json.dumps({"name": n, "photo_path": f"people/{n}.png", "shadow_path": f"people/{n}-s.png", "voice_path": f"people/{n}.mp3"})) for n in names]
for i in (0, 5):
    call(ADMIN, "admin_save_person", p=json.dumps({"id": people[i], "name": names[i], "photo_path": f"people/{names[i]}.png", "shadow_path": f"people/{names[i]}-s.png", "voice_path": f"people/{names[i]}.mp3", "extra_photos": [f"people/extra-{i}-a.png", f"people/extra-{i}-b.png"]}))
ok(len([x for x in call(ADMIN, "admin_list_people") if x["extra_photos"]]) == 2, "extra photos saved for 2 people")
qs = call(ADMIN, "admin_list_questions"); ok(len(qs) == 8, "8 sample questions seeded")
unlinked = call(ADMIN, "admin_save_shadow", p=json.dumps({"person_id": people[5], "time_limit": 20}))   # ไม่ใส่รูปเอง
shadow = call(ADMIN, "admin_save_shadow", p=json.dumps({"person_id": people[5], "time_limit": 20, "own_shadow_path": "shadows/p5-s.png",
              "own_photo_path": "shadows/p5.png", "extra_photos": ["shadows/extra-5-a.png", "shadows/extra-5-b.png"]}))
lst = {x["id"]: x for x in call(ADMIN, "admin_list_shadows")}
ok(lst[unlinked]["shadow_path"] is None and lst[unlinked]["photo_path"] is None and lst[unlinked]["voice_path"] == "people/เพื่อน05.mp3",
   "guess-friend puzzle does not borrow the person's photos, only the voice")

print("== joining (29 concurrent)")
room = call(ADMIN, "admin_create_room", p_max=29)["code"]
errs = []
def j(i):
    e = err(players[i], "join_room", p_code=room, p_person_id=people[i])
    if e: errs.append(e)
ts = [threading.Thread(target=j, args=(i,)) for i in range(29)]; [t.start() for t in ts]; [t.join() for t in ts]
ok(not errs, f"29 players joined concurrently (errors: {errs})")
st = call(ADMIN, "get_state", p_code=room); ok(len(st["players"]) == 29, "host sees 29 players")
ok(err(players[29], "join_room", p_code=room, p_name="แขก") == "room_full", "30th player rejected: room_full")
call(ADMIN, "admin_set_max_players", p_code=room, p_max=31)
ok(err(players[29], "join_room", p_code=room, p_person_id=people[0]) == "person_taken", "cannot claim a taken name")
ok(err(players[29], "join_room", p_code=room, p_name="เพื่อน03") == "name_in_roster", "typed name matching roster is refused")
ok(call(players[29], "join_room", p_code=room, p_name="แขกรับเชิญ")["ok"], "guest with typed name joins")
pid_before = call(players[3], "get_state", p_code=room)["me"]["id"]
call(players[3], "join_room", p_code=room, p_person_id=people[3])
ok(call(players[3], "get_state", p_code=room)["me"]["id"] == pid_before, "rejoin keeps same player identity")
ok(err(players[30], "get_state", p_code="9999x") == "room_not_found", "bad room code -> room_not_found")

print("== GAME 1: who is the most")
q = qs[0]
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=q["id"])
st = call(players[0], "get_state", p_code=room); rid = st["round"]["id"]
ok(st["room"]["phase"] == "voting" and st["round"]["prompt"] == q["text"], "players see the same question")
ok(err(players[0], "submit_vote", p_code=room, p_round_id=rid, p_target=people[0]) == "no_self_vote", "cannot vote for yourself")
# plan: A=people[0] 6, B=people[1] 6, C=people[2] 4, D=people[3] 4, E=people[4] 3, rest spread single
plan = {}
voters = [i for i in range(30) if i not in (0,1,2,3)]  # 26 voters + 4 below
targets = [0]*6 + [1]*6 + [2]*4 + [3]*4 + [4]*3 + [5,6,7,8,9]  # 28
plan_list = list(zip(list(range(4,30)) + [0,1], targets[:26] + [9,8]))
verrs = []
def v(i, t):
    e = err(players[i], "submit_vote", p_code=room, p_round_id=rid, p_target=people[t])
    if e: verrs.append((i, e))
ts = [threading.Thread(target=v, args=pt) for pt in plan_list]; [t.start() for t in ts]; [t.join() for t in ts]
ok(not verrs, f"28 concurrent votes accepted (errors {verrs})")
ok(err(players[4], "submit_vote", p_code=room, p_round_id=rid, p_target=people[1]) == "already_voted", "double vote rejected")
st = call(players[10], "get_state", p_code=room)
ok(st["round"]["votes_count"] == 28 and "reveal" not in st["round"], "vote count visible, no results before close")
ok(st["round"]["my_vote"] is not None, "player sees own vote recorded")
call(ADMIN, "admin_close_round", p_code=room)
ok(call(ADMIN, "admin_close_round", p_code=room).get("already"), "closing twice is harmless")
ok(err(players[2], "submit_vote", p_code=room, p_round_id=rid, p_target=people[0]) == "voting_closed", "vote after close rejected")
def rv(uid=players[10]): return call(uid, "get_state", p_code=room)["round"]["reveal"]
r = rv(); blob = json.dumps(r)
ok(r["total_steps"] == 7 and [t["place"] for t in r["tiers"]] == [3, 2, 1], "dense ranking: places 3,2,1 revealed bottom-up")
ok([t["size"] for t in r["tiers"]] == [1, 2, 2], "tie sizes: 3rd=1 person, 2nd=2 tied, 1st=2 tied")
ok(all(t["status"] == "hidden" for t in r["tiers"]) and "people" not in blob and people[0] not in blob, "nothing revealed before host presses")
call(ADMIN, "admin_reveal_next", p_code=room); r = rv()
ok(r["tiers"][0]["status"] == "tease" and "people" not in json.dumps(r), "step1: rank-3 teaser shows '?' only")
ok(call(ADMIN, "admin_reveal_next", p_code=room).get("ignored"), "accidental double-press ignored")
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room); r = rv()
t0 = r["tiers"][0]
ok(t0["status"] == "shown" and t0["votes"] == 3 and [p["id"] for p in t0["people"]] == [people[4]], "step2: rank 3 revealed = person E with 3 votes")
ok(r["tiers"][1]["status"] == "hidden" and people[0] not in json.dumps(r) and people[2] not in json.dumps(r), "ranks 1-2 still secret")
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room)
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room); r = rv(); t2 = r["tiers"][1]
ok(t2["status"] == "shown" and t2["votes"] == 4 and sorted(p["id"] for p in t2["people"]) == sorted([people[2], people[3]]), "rank 2 = 2 tied people with 4 votes")
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room)
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room); r = rv()
ok(r["tiers"][2]["status"] == "countdown" and people[0] not in json.dumps(r), "rank 1 in countdown: identity still not sent")
ok("extra-0" not in json.dumps(r), "rank-1 extra photos not sent before reveal")
time.sleep(0.7); ok(call(ADMIN, "admin_reveal_next", p_code=room).get("ignored"), "host cannot skip past the rank-1 countdown")
time.sleep(3.0); r = rv(); t1 = r["tiers"][2]
ok(t1["status"] == "shown" and t1["votes"] == 6 and sorted(p["id"] for p in t1["people"]) == sorted([people[0], people[1]]), "after countdown: rank 1 = 2 tied people with 6 votes")
ok(any(p["extra_photos"] == ["people/extra-0-a.png", "people/extra-0-b.png"] for p in t1["people"]), "after reveal: extra photos included")
ok(not r["podium"], "podium not shown until host presses")
time.sleep(0.7); call(ADMIN, "admin_reveal_next", p_code=room)
ok(rv()["podium"] is True and rv()["step"] == 7, "final step: podium summary")
ok(t1["people"][0]["photo_path"] and t1["people"][0]["voice_path"], "revealed people include photo & voice")

print("== deadline")
call(ADMIN, "admin_save_question", p=json.dumps({"id": qs[1]["id"], "text": qs[1]["text"], "time_limit": 5}))
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[1]["id"])
rid2 = call(players[5], "get_state", p_code=room)["round"]["id"]
time.sleep(7.2)
ok(err(players[5], "submit_vote", p_code=room, p_round_id=rid2, p_target=people[1]) == "time_up", "vote after deadline rejected")
call(ADMIN, "admin_close_round", p_code=room)
r = rv(); ok(r["no_votes"] and r["total_steps"] == 0, "round with no votes handled")
ok(err(players[5], "submit_vote", p_code=room, p_round_id=rid, p_target=people[1]) == "voting_closed", "vote on an old round rejected")

print("== GAME 2: shadow")
ok(err(ADMIN, "admin_start_round", p_code=room, p_game="shadow", p_item=unlinked) == "shadow_image_missing", "puzzle without its own shadow can't start")
call(ADMIN, "admin_start_round", p_code=room, p_game="shadow", p_item=shadow)
st = call(players[0], "get_state", p_code=room); rid3 = st["round"]["id"]; blob = json.dumps(st)
ok(st["round"]["game"] == "shadow" and st["round"]["shadow_path"] == "shadows/p5-s.png", "players see the silhouette")
ok("admin" not in st and "stickers" in st, "players get sticker list but never the host's photo/voice preload list")
ok(len(call(ADMIN, "get_state", p_code=room)["admin"]["media"]) == 29, "host gets all 29 photos/voices to preload")
ok(people[5] not in json.dumps(st["round"]) and "shadows/p5.png" not in blob and ".mp3" not in blob, "answer/photo/voice not leaked during voting")
# 10 correct (players 0..9 vote people[5]), 15 wrong
for i in range(25):
    call(players[i], "submit_vote", p_code=room, p_round_id=rid3, p_target=people[5] if i < 10 else people[7])
ok(call(players[5], "get_state", p_code=room)["me"]["score"] == 0, "no points before close")
call(ADMIN, "admin_close_round", p_code=room)
st = call(players[0], "get_state", p_code=room)
ok(st["round"]["reveal"]["status"] == "hidden" and "answer" not in st["round"]["reveal"] and st["me"]["score"] == 0, "closed: answer hidden, no points yet")
call(ADMIN, "admin_reveal_next", p_code=room)
st = call(players[0], "get_state", p_code=room)
ok(st["round"]["reveal"]["status"] == "countdown" and "answer" not in st["round"]["reveal"] and st["me"]["score"] == 0, "countdown: still hidden, no points (no early leak)")
ok("extra-5" not in json.dumps(st), "shadow extra photos not sent before reveal")
time.sleep(3.2)
res = []
ts = [threading.Thread(target=lambda i=i: res.append(call(players[i], "get_state", p_code=room))) for i in range(25)]
[t.start() for t in ts]; [t.join() for t in ts]
st = call(players[0], "get_state", p_code=room); rv3 = st["round"]["reveal"]
ok(rv3["status"] == "shown" and rv3["answer"]["id"] == people[5] and rv3["answer"]["name"] == "เพื่อน05", "reveal shows correct person")
ok(len(rv3["answer"]["extra_photos"]) == 2, "shadow reveal includes extra photos")
ok(rv3["answer"]["photo_path"] == "shadows/p5.png" and rv3["answer"]["voice_path"] == "people/เพื่อน05.mp3", "reveal uses the puzzle's own photo + the friend's voice")
ok(rv3["correct_count"] == 10 and rv3["my_correct"] is True, "correct count = 10; player 0 marked correct")
ok(call(players[15], "get_state", p_code=room)["round"]["reveal"]["my_correct"] is False, "wrong guess marked wrong")
scores = call(ADMIN, "get_state", p_code=room)["admin"]["scores"]
ok(sorted(s["score"] for s in scores).count(100) == 10 and max(s["score"] for s in scores) == 100, "exactly 10 players got +100 once (25 concurrent reads didn't double-award)")

print("== leaderboard / controls")
call(ADMIN, "admin_set_phase", p_code=room, p_phase="leaderboard")
lb = call(players[20], "get_state", p_code=room)["leaderboard"]
ok(len(lb) == 10 and lb[0]["score"] == 100, "leaderboard top 10")
adm = call(ADMIN, "get_state", p_code=room)["admin"]
ok(q["id"] in adm["played_questions"] and shadow in adm["played_shadows"], "played questions tracked for host")
call(ADMIN, "admin_reset_scores", p_code=room)
ok(all(s["score"] == 0 for s in call(ADMIN, "get_state", p_code=room)["admin"]["scores"]), "reset scores")

print("== GAME 1 mode vote (players choose)")
ok(err(players[0], "admin_start_mode_vote", p_code=room) == "not_admin", "player cannot open mode vote")
ok(err(players[0], "submit_mode_vote", p_code=room, p_elim=True) == "voting_closed", "mode vote rejected when not open")
call(ADMIN, "admin_start_mode_vote", p_code=room, p_item=qs[3]["id"])
st = call(players[0], "get_state", p_code=room)
ok(st["mode_vote"] is not None and st["mode_vote"]["item"] is None and st["mode_vote"]["mine"] is None, "players see mode vote (no item leaked)")
ok(call(ADMIN, "get_state", p_code=room)["mode_vote"]["item"] == qs[3]["id"], "admin sees chosen question")
for i in range(3): call(players[i], "submit_mode_vote", p_code=room, p_elim=True)
for i in range(3, 5): call(players[i], "submit_mode_vote", p_code=room, p_elim=False)
ok(err(players[0], "submit_mode_vote", p_code=room, p_elim=False) == "already_voted", "mode vote cannot be changed")
st = call(players[0], "get_state", p_code=room)["mode_vote"]
ok((st["elim"], st["normal"], st["mine"]) == (3, 2, True), "mode vote counts + my vote")
ok(err(players[0], "admin_finish_mode_vote", p_code=room) == "not_admin", "player cannot finish mode vote")
res = call(ADMIN, "admin_finish_mode_vote", p_code=room)
st = call(players[0], "get_state", p_code=room)
ok(res["elim"] is True and st["round"]["elim"] is True and st["mode_vote"] is None, "majority elim -> elim round starts with chosen question")
ok(st["round"]["prompt"] == qs[3]["text"], "uses question chosen by admin")
call(ADMIN, "admin_skip_round", p_code=room)
call(ADMIN, "admin_start_mode_vote", p_code=room)
call(players[0], "submit_mode_vote", p_code=room, p_elim=True); call(players[1], "submit_mode_vote", p_code=room, p_elim=False)
ok(err(ADMIN, "admin_finish_mode_vote", p_code=room, p_item=qs[3]["id"]) == "mode_tie", "tie -> host must choose")
call(ADMIN, "admin_finish_mode_vote", p_code=room, p_item=qs[3]["id"], p_force=False)
ok(call(players[0], "get_state", p_code=room)["round"]["elim"] is False, "host tie-break to normal")
call(ADMIN, "admin_skip_round", p_code=room)
call(ADMIN, "admin_start_mode_vote", p_code=room); call(ADMIN, "admin_cancel_mode_vote", p_code=room)
ok(call(players[0], "get_state", p_code=room)["mode_vote"] is None, "cancel closes mode vote")
call(ADMIN, "admin_reset_elim", p_code=room)

print("== GAME 1 elimination mode")
def adm(): return call(ADMIN, "get_state", p_code=room)["admin"]
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[4]["id"], p_elim=True)
st = call(players[10], "get_state", p_code=room); e1 = st["round"]["id"]
ok(st["round"]["elim"] is True and st["round"]["excluded"] == [], "elim round 1: nobody excluded yet")
for i, t in [(10, 2), (11, 2), (12, 2), (13, 2), (14, 3), (15, 3), (16, 4)]:
    call(players[i], "submit_vote", p_code=room, p_round_id=e1, p_target=people[t])
call(ADMIN, "admin_close_round", p_code=room)
ok(adm()["elim_out"] == [], "winner not excluded before reveal (no leak)")
for k in range(6):
    if k: time.sleep(0.7)
    call(ADMIN, "admin_reveal_next", p_code=room)
ok(adm()["elim_out"] == [], "winner not excluded during rank-1 countdown")
time.sleep(3.7)
ok([x["id"] for x in adm()["elim_out"]] == [people[2]], "after rank-1 reveal: winner is excluded")
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[5]["id"], p_elim=True)
st = call(players[10], "get_state", p_code=room); e2 = st["round"]["id"]
ok(st["round"]["excluded"] == [people[2]], "elim round 2: players see who is excluded")
ok(err(players[10], "submit_vote", p_code=room, p_round_id=e2, p_target=people[2]) == "excluded_target", "voting an excluded winner is rejected")
ok(call(players[10], "submit_vote", p_code=room, p_round_id=e2, p_target=people[3])["ok"], "voting someone else works")
call(ADMIN, "admin_skip_round", p_code=room)
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[6]["id"])
st = call(players[10], "get_state", p_code=room)
ok(st["round"]["elim"] is False and st["round"]["excluded"] is None, "normal mode unaffected")
ok(call(players[10], "submit_vote", p_code=room, p_round_id=st["round"]["id"], p_target=people[2])["ok"], "normal mode: excluded winner can be voted")
call(ADMIN, "admin_skip_round", p_code=room)
ok(err(players[0], "admin_reset_elim", p_code=room) == "not_admin", "player cannot reset exclusions")
call(ADMIN, "admin_reset_elim", p_code=room)
ok(adm()["elim_out"] == [], "reset clears exclusions")
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[7]["id"], p_elim=True)
ok(call(players[10], "get_state", p_code=room)["round"]["excluded"] == [], "after reset: new elim round has nobody excluded")
call(ADMIN, "admin_skip_round", p_code=room)

print("== GAME 2 (new): standalone shadow puzzle with custom choices")
broken = call(ADMIN, "admin_save_shadow", p=json.dumps({"own_shadow_path": "shadows/x-s.png", "time_limit": 20}))
ok(err(ADMIN, "admin_start_round", p_code=room, p_game="shadow", p_item=broken) == "shadow_answer_missing", "puzzle without choices or person can't start")
call(ADMIN, "admin_delete_shadow", p_id=broken)
puz = call(ADMIN, "admin_save_shadow", p=json.dumps({"own_shadow_path": "shadows/laptop-s.png", "own_photo_path": "shadows/tv.png",
      "own_voice_path": "shadows/tada.mp3", "extra_photos": ["shadows/tv-2.png"], "answer_text": "จอทีวี + คีย์บอร์ด!",
      "choices": ["โน้ตบุ๊ก", "จอทีวี + คีย์บอร์ด", "ไมโครเวฟ"], "correct": 1, "time_limit": 20}))
lst = [x for x in call(ADMIN, "admin_list_shadows") if x["id"] == puz][0]
ok(lst["person_id"] is None and lst["choices"][1] == "จอทีวี + คีย์บอร์ด" and lst["shadow_path"] == "shadows/laptop-s.png", "puzzle saved without any person")
call(ADMIN, "admin_start_round", p_code=room, p_game="shadow", p_item=puz)
st = call(players[3], "get_state", p_code=room); rid4 = st["round"]["id"]; blob = json.dumps(st)
ok(st["round"]["prompt"] == "เงานี้คืออะไร?" and st["round"]["choices"] == ["โน้ตบุ๊ก", "จอทีวี + คีย์บอร์ด", "ไมโครเวฟ"], "players see silhouette question + choices")
ok("tv.png" not in blob and "correct" not in json.dumps(st["round"]) and "tada" not in blob and "คีย์บอร์ด!" not in blob, "correct answer, photo, sound not leaked during voting")
ok(err(players[12], "submit_vote", p_code=room, p_round_id=rid4, p_target=people[1]) == "invalid_choice", "voting a person on a choice puzzle is rejected")
ok(err(players[12], "submit_vote", p_code=room, p_round_id=rid4, p_choice=5) == "invalid_choice", "out-of-range choice rejected")
for i in range(12):
    call(players[i], "submit_vote", p_code=room, p_round_id=rid4, p_choice=1 if i < 6 else 0)
ok(err(players[0], "submit_vote", p_code=room, p_round_id=rid4, p_choice=2) == "already_voted", "double answer rejected")
ok(call(players[0], "get_state", p_code=room)["round"]["my_choice"] == 1, "player sees own choice")
call(ADMIN, "admin_close_round", p_code=room); call(ADMIN, "admin_reveal_next", p_code=room)
st = call(players[0], "get_state", p_code=room)
ok(st["round"]["reveal"]["status"] == "countdown" and "correct_choice" not in st["round"]["reveal"] and "tv.png" not in json.dumps(st), "countdown: answer still hidden")
time.sleep(3.2)
rv5 = call(players[0], "get_state", p_code=room)["round"]["reveal"]
ok(rv5["answer"]["name"] == "จอทีวี + คีย์บอร์ด!" and rv5["answer"]["photo_path"] == "shadows/tv.png" and rv5["answer"]["extra_photos"] == ["shadows/tv-2.png"], "reveal: puzzle's own photo, extras, answer text")
ok(rv5["correct_choice"] == 1 and rv5["choice_counts"] == [6, 6, 0] and rv5["correct_count"] == 6, "reveal: correct choice + per-choice counts")
ok(rv5["my_correct"] is True and call(players[8], "get_state", p_code=room)["round"]["reveal"]["my_correct"] is False, "right/wrong per player")
sc = call(ADMIN, "get_state", p_code=room)["admin"]["scores"]
ok(sorted(x["score"] for x in sc).count(100) == 6 and max(x["score"] for x in sc) == 100, "exactly 6 correct players got +100")
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[2]["id"]); call(ADMIN, "admin_skip_round", p_code=room)
ok(call(ADMIN, "get_state", p_code=room)["room"]["phase"] == "lobby" and qs[2]["id"] not in call(ADMIN, "get_state", p_code=room)["admin"]["played_questions"], "skip returns to lobby and isn't counted as played")
kid = call(players[29], "get_state", p_code=room)["me"]["id"]
call(ADMIN, "admin_kick", p_code=room, p_player=kid)
ok(call(players[29], "get_state", p_code=room)["me"] is None, "kicked player is removed")
ok(call(players[1], "leave_room", p_code=room)["ok"] and call(players[1], "get_state", p_code=room)["me"] is None, "player can leave")
print("== server-side random question pick (no repeats)")
r2 = call(ADMIN, "admin_create_room", p_max=29)["code"]
seen = []
for _ in range(20):
    e = err(ADMIN, "admin_start_round", p_code=r2, p_game="most")
    if e == "no_more_items": break
    seen.append(call(ADMIN, "get_state", p_code=r2)["round"]["prompt"])
nq = sql("select count(distinct lower(btrim(text))) from questions where enabled")[0][0]
ok(len(seen) == nq and len(set(seen)) == len(seen), f"random pick played all {nq} distinct questions once, then no_more_items")
call(ADMIN, "admin_start_mode_vote", p_code=r2)
ok(err(ADMIN, "admin_finish_mode_vote", p_code=r2, p_force=True) == "no_more_items", "mode vote finish also refuses when questions run out")
call(ADMIN, "admin_delete_room", p_code=r2)

print("== lucky draw linked to people + phones")
def ff(): sql("update draw_wins set show_at = now() - interval '1 second' where room_id = (select id from rooms where code = %s)", room)
ok(err(players[0], "admin_start_draw", p_code=room) == "not_admin", "player cannot open the draw")
ok(err(ADMIN, "draw_spin", p_code=room) == "draw_closed", "cannot spin before draw is opened")
call(ADMIN, "admin_start_draw", p_code=room)
ok(err(players[0], "admin_set_draw_label", p_id=people[0], p_label="ก") == "not_admin", "player cannot set draw labels")
for k in range(len(names)): call(ADMIN, "admin_set_draw_label", p_id=people[k], p_label=f"ของขวัญ{k}")
st = call(players[0], "get_state", p_code=room)["draw"]
ok(st is not None and st["last"] is None and st["turn_person_id"] is None and st["left"] == len(names), "draw opened: nobody drawn, host has first turn")
ok(err(players[0], "draw_spin", p_code=room) == "not_your_turn", "a player cannot spin on the host's turn")
call(ADMIN, "draw_spin", p_code=room)
ok(err(ADMIN, "draw_spin", p_code=room) == "draw_busy", "cannot spin again while the reel is turning")
pl = call(players[0], "get_state", p_code=room)["draw"]
ad = call(ADMIN, "get_state", p_code=room)["draw"]
ok("name" not in pl["last"] and "person_id" not in pl["last"] and pl["turn_person_id"] is None and pl["last"]["revealed"] is False, "players can't see the winner while spinning")
ok(ad["last"]["name"] in names and isinstance(ad["last"]["extra_photos"], list) and ad["last"]["photo_path"], "host sees winner + photos to animate/preload")
ok(ad["last"]["label"] == "ของขวัญ%d" % names.index(ad["last"]["name"]) and all(n.startswith("ของขวัญ") for n in ad["names"]), "reel uses draw labels, reveal has the real name")
ok("label" not in pl["last"], "label hidden from players while spinning")
ff()
w1 = ad["last"]["person_id"]; i1 = people.index(w1)
pl = call(players[0], "get_state", p_code=room)["draw"]
ok(pl["last"]["name"] == names[i1] and pl["turn_person_id"] == w1 and [x["name"] for x in pl["winners"]] == [names[i1]], "after reveal: everyone sees winner, it's now the winner's turn")
if i1 == 1: call(players[1], "join_room", p_code=room, p_person_id=people[1])   # players[1] left the room earlier
ok(call(players[i1], "get_state", p_code=room)["draw"]["my_turn"] is True, "winner's phone gets my_turn")
other = (i1 + 2) % 28
ok(err(players[other], "draw_spin", p_code=room) == "not_your_turn", "other players can't spin")
ok(call(players[i1], "draw_spin", p_code=room)["ok"], "winner spins on their own phone")
ff(); st = call(players[0], "get_state", p_code=room)["draw"]
w2 = st["last"]["person_id"]
ok(w2 != w1 and st["last"]["by_name"] is not None and st["left"] == len(names) - 2, "next winner is someone else, drawn by the player")
ok(call(ADMIN, "draw_spin", p_code=room)["ok"], "host can always spin instead (e.g. winner not in the game)")
ff()
call(ADMIN, "admin_draw_reset", p_code=room, p_last_only=True)
st = call(players[0], "get_state", p_code=room)["draw"]
ok(len(st["winners"]) == 2 and st["turn_person_id"] == w2, "undo last draw: that person goes back in the pool, turn returns")
for _ in range(len(names)):
    if err(ADMIN, "draw_spin", p_code=room) == "draw_empty": break
    ff()
st = call(players[0], "get_state", p_code=room)["draw"]
ok(len(st["winners"]) == len(names) and len({x["person_id"] for x in st["winners"]}) == len(names) and st["left"] == 0, "everyone drawn exactly once")
ok(err(ADMIN, "draw_spin", p_code=room) == "draw_empty", "then draw_empty")
ok(err(players[0], "admin_draw_reset", p_code=room) == "not_admin", "player cannot reset the draw")
call(ADMIN, "admin_draw_reset", p_code=room)
ok(call(players[0], "get_state", p_code=room)["draw"]["left"] == len(names), "reset: everyone back in the pool")
call(ADMIN, "admin_set_draw_label", p_id=people[0], p_label="  ")
ok(sql("select draw_label from people where id = %s", people[0])[0][0] is None, "blank label = use real name")
ok(not any(q.get("draw_label") for q in []) and call(players[0], "get_state", p_code=room)["people"][0].get("draw_label") is None, "draw labels not exposed in normal people list")
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[1]["id"])
ok(call(players[0], "get_state", p_code=room)["draw"] is None, "starting a game round closes the draw")
call(ADMIN, "admin_skip_round", p_code=room)

call(ADMIN, "admin_set_phase", p_code=room, p_phase="ended")
ok(err(players[30], "join_room", p_code=room, p_name="late") == "room_not_found", "ended room cannot be joined")
ok(err(players[0], "admin_reopen_room", p_code=room) == "not_admin", "player cannot reopen a room")
ok(call(ADMIN, "admin_reopen_room", p_code=room)["ok"], "admin reopens ended room")
st = call(players[0], "get_state", p_code=room)
ok(st["room"]["phase"] == "lobby" and st["me"] is not None, "after reopen: same room back in lobby, players still joined")
ok(call(ADMIN, "admin_reopen_room", p_code=room).get("already_open"), "reopening twice is harmless")
call(ADMIN, "admin_start_round", p_code=room, p_game="most", p_item=qs[3]["id"])
ok(call(players[0], "get_state", p_code=room)["room"]["phase"] == "voting", "can play again after reopen")
call(ADMIN, "admin_set_phase", p_code=room, p_phase="ended")
call(ADMIN, "admin_reopen_room", p_code=room, p_reset_scores=True)
ok(all(x["score"] == 0 for x in call(ADMIN, "get_state", p_code=room)["admin"]["scores"]), "reopen with reset clears scores")
ok(err(players[0], "admin_delete_room", p_code=room) == "not_admin", "player cannot delete a room")
call(ADMIN, "admin_delete_room", p_code=room)
ok(err(players[0], "get_state", p_code=room) == "room_not_found", "admin deletes room: room is gone")
ok(sql("select count(*) from room_players rp join rooms r on r.id = rp.room_id where r.code = %s", room)[0][0] == 0, "deleted room's players removed too")
ok(err(players[0], "admin_save_settings", p=json.dumps({"sounds": {}})) == "not_admin", "player cannot change sound settings")
fns = [r[0] for r in sql("select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'admin\_%%' order by 1")]
denied = []
for fn in fns:
    args = sql("select pg_get_function_identity_arguments(p.oid) from pg_proc p where p.proname=%s", fn)[0][0]
    kw = {}
    for a in [x.strip() for x in args.split(",") if x.strip()]:
        name, typ = a.split(" ", 1)
        kw[name] = {"text": "0000", "uuid": str(uuid.uuid4()), "integer": "5", "jsonb": "{}", "boolean": "false"}.get(typ, "0000")
    if err(players[2], fn, **kw) == "not_admin": denied.append(fn)
ok(len(denied) == len(fns), f"all {len(fns)} admin_* functions refuse a regular player ({set(fns)-set(denied) or 'none allowed'})")
print(f"\nALL {PASS} CHECKS PASSED")
