#!/bin/sh
set -e
HOST="${MYSQL_HOST}"
PORT="${MYSQL_PORT:-3306}"
USER="${MYSQL_USER:-root}"
PASS="${MYSQL_PASSWORD:-}"
if [ -z "$HOST" ]; then
  exit 0
fi
for i in $(seq 1 60); do
  if mysqladmin ping -h "$HOST" -P "$PORT" -u "$USER" -p"$PASS" --silent; then
    exit 0
  fi
  sleep 2
done
exit 1
