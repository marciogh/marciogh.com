#!/bin/sh
# Uploads dist/ to a folder of the website: ./publish.sh app, or ./publish.sh next
# for a preview. Build first, with BASE_PATH=/next/ for the preview.
set -eu

folder=${1:?Usage: publish.sh app|next}
case $folder in app | next) ;; *) echo "Use app or next." >&2 && exit 1 ;; esac

cd "$(dirname "$0")/dist"
grep -q "\"/$folder/assets/" index.html || { echo "dist/ wasn't built for /$folder/." >&2 && exit 1; }
target=s3://marciogh.com/$folder

# New files go up before the page that needs them, and old ones are removed last.
aws s3 cp assets "$target/assets" --recursive --cache-control "public, max-age=31536000, immutable"
aws s3 cp . "$target" --recursive --exclude "assets/*" --cache-control "no-cache"
aws s3 sync . "$target" --delete --size-only

aws cloudfront create-invalidation --distribution-id EHQ87TGSL1YZP --paths "/$folder" "/$folder/*" --query Invalidation.Status --output text
