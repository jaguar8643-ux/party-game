#!/bin/sh
# Full local E2E: fresh DB + admin user, rebuild site against fake API, admin UI setup, then the game.
cd "$(dirname "$0")"
./start_pg.sh
curl -s -o /dev/null localhost:4173 || (cd .. && setsid nohup npx vite preview --port 4173 --strictPort > /tmp/preview.log 2>&1 &)
./reset.sh
psql -h /tmp -p 54322 -U postgres -d pg -q -c "insert into auth.users(email,encrypted_password) values ('admin@party.test','secret123'); insert into public.admins(user_id) select id from auth.users where email='admin@party.test';"
rm -rf .media/*
pkill -f fake-supabase.mjs; sleep 0.5; (nohup node fake-supabase.mjs > /tmp/fake.log 2>&1 &); sleep 1
(cd .. && cp .env.test.local .env.local && npx vite build --mode test >/dev/null 2>&1; rm .env.local)
python3 e2e_admin.py 2>&1 | grep -E "✓|ERRORS|Error"
python3 e2e_game.py 2>&1 | grep -v -E "agent-proxy|accounts.google|If a host|Allowed domains|Use the Read"
python3 e2e_draw.py 2>&1 | grep -v -E "agent-proxy|accounts.google|If a host|Allowed domains|Use the Read"
