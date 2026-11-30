#!/bin/sh
# Headers for the video-feedback MCP server (.mcp.json, headersHelper): a Cloudflare Access service token
# that reaches https://feedback.migratingdragons.com/api/admin. Read from ~/.config/video-feedback/service-token.env
# (mode 600, with CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET; VIDEO_FEEDBACK_TOKEN_FILE names another file).
# Prints the headers as one JSON object. Never commit the values.
f="${VIDEO_FEEDBACK_TOKEN_FILE:-$HOME/.config/video-feedback/service-token.env}"
if [ ! -r "$f" ]; then
  echo "video-feedback: no access token on this machine (expected $f); copy yours there (mode 600) or ask Tim for one" >&2
  exit 1
fi
CF_ACCESS_CLIENT_ID= CF_ACCESS_CLIENT_SECRET=
. "$f"
if [ -z "$CF_ACCESS_CLIENT_ID" ] || [ -z "$CF_ACCESS_CLIENT_SECRET" ]; then
  echo "video-feedback: $f must set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET" >&2
  exit 1
fi
printf '{"CF-Access-Client-Id":"%s","CF-Access-Client-Secret":"%s"}\n' "$CF_ACCESS_CLIENT_ID" "$CF_ACCESS_CLIENT_SECRET"
