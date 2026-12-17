#!/bin/sh
# Start the local test Postgres (creates it on first run)
[ -d /tmp/pgdata ] || { mkdir -p /tmp/pgdata && chown postgres /tmp/pgdata && su postgres -c "/usr/lib/postgresql/16/bin/initdb -D /tmp/pgdata -A trust >/dev/null"; }
pg_isready -h /tmp -p 54322 >/dev/null 2>&1 || rm -f /tmp/pgdata/postmaster.pid
pg_isready -h /tmp -p 54322 >/dev/null 2>&1 || setsid su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pgdata -o '-p 54322 -k /tmp' -l /tmp/pg.log start" >/dev/null
sleep 2
psql -h /tmp -p 54322 -U postgres -tAc "select 1 from pg_database where datname='pg'" | grep -q 1 || psql -h /tmp -p 54322 -U postgres -qc "create database pg"
