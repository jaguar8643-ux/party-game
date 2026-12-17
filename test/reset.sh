#!/bin/sh
cd "$(dirname "$0")"
./start_pg.sh
psql -h /tmp -p 54322 -U postgres -q -c "drop database if exists pg" -c "create database pg"
psql -h /tmp -p 54322 -U postgres -d pg -q -v ON_ERROR_STOP=1 -f supabase_stub.sql -f ../supabase/schema.sql 2>&1 | grep -v -E "NOTICE|WARNING|HINT"
true
