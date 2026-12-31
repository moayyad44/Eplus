#!/bin/sh
# Installs / updates the growth engine on the clinic's own Cloudflare account. Run by deploy-engine.bat inside Docker.
# Needs CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID when the token sees more than one account).
# Safe to run again: it reuses the same database and the same sync key, and only uploads the new code.
set -e
cd /app
echo "1/5  Installing tools..."
npm ci --no-audit --no-fund --loglevel=error >/dev/null

echo "2/5  Database (D1: eplus-growth)..."
DB_ID=$(npx wrangler d1 list --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const r=JSON.parse(s).find(x=>x.name==="eplus-growth");process.stdout.write(r?r.uuid:"")}catch{}})')
if [ -z "$DB_ID" ]; then
  npx wrangler d1 create eplus-growth >/dev/null
  DB_ID=$(npx wrangler d1 list --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).find(x=>x.name==="eplus-growth");process.stdout.write(r?r.uuid:"")})')
fi
[ -n "$DB_ID" ] || { echo "Could not create or find the database. Check the token permissions (D1: Edit)."; exit 1; }
# A private copy of the settings with this clinic's database id (wrangler.toml itself is never changed).
sed "s/00000000-0000-0000-0000-000000000000/$DB_ID/" wrangler.toml > wrangler.deploy.toml
npx wrangler d1 migrations apply eplus-growth --remote --config wrangler.deploy.toml

echo "3/5  Uploading the engine..."
OUT=$(npx wrangler deploy --config wrangler.deploy.toml 2>&1) || { echo "$OUT"; exit 1; }
echo "$OUT" | tail -n 8
URL=$(echo "$OUT" | grep -o 'https://[a-zA-Z0-9.-]*\.workers\.dev' | head -n 1)

echo "4/5  Sync key..."
if [ ! -s .sync-secret ]; then
  node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("base64url"))' > .sync-secret
  FRESH=1
fi
# Sent only when it is new (or when asked), so running the script again does not disconnect the clinic.
if [ -n "$FRESH" ] || [ "$RESET_SYNC" = "1" ]; then
  npx wrangler secret put SYNC_SECRET --config wrangler.deploy.toml < .sync-secret >/dev/null
fi

echo "5/5  Checking..."
if [ -n "$URL" ]; then
  node -e 'fetch(process.argv[1]).then(r=>r.json()).then(j=>{if(!j.ok)throw 0;console.log("Engine answers: OK")}).catch(()=>{console.log("The engine did not answer yet - wait a minute and open the link in a browser.")})' "$URL" || true
fi
echo
echo "================================================================"
echo " Copy these two values into EmergencyPlus:"
echo "   Growth > Connections (ربط الحسابات)"
echo
echo "   Engine link (رابط المحرّك):  ${URL:-see the deploy output above}"
echo "   Sync key   (مفتاح المزامنة): $(cat .sync-secret)"
echo
echo " Keep the sync key private. It is also saved in growth-engine\\.sync-secret"
echo "================================================================"
