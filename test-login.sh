#!/usr/bin/env bash
curl -s -i -X POST 'http://127.0.0.1:3000/api/trpc/auth.login?batch=1' -H 'content-type: application/json' --data-binary @/tmp/login-payload.json
