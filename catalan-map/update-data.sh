#!/bin/sh
# Re-export the Google Sheet "Catalan Word Changes" into data/, one CSV per tab
# (UTF-8, the sheet's own column order). Run it after every sheet update:
#
#   sh ~/newton-liu.com/catalan-map/update-data.sh
#
# The sheet must stay readable by anyone with the link. Nothing in the sheet is changed.
# A tab that fails to download leaves its old CSV in place and stops the script.
set -eu

SHEET=1VkpnzvzoMatj9Aksh_FFEmpL6lmHa1iqqMAx0iut3_s
DATA="$(cd "$(dirname "$0")" && pwd)/data"

for tab in 0:changes 1:words 2:categories 3:points 4:lexical; do
  gid=${tab%%:*}
  name=${tab#*:}
  curl -sfL "https://docs.google.com/spreadsheets/d/$SHEET/export?format=csv&gid=$gid" -o "$DATA/$name.csv.part" ||
    { rm -f "$DATA/$name.csv.part"; echo "Could not download the $name tab (gid $gid); $name.csv is unchanged." >&2; exit 1; }
  mv "$DATA/$name.csv.part" "$DATA/$name.csv"
  rows=$(($(python3 -c "import csv,sys; print(sum(1 for _ in csv.reader(open(sys.argv[1], encoding='utf-8'))))" "$DATA/$name.csv") - 1))
  echo "$name.csv: $rows rows"
done

# Optional tabs: a download that fails leaves the old CSV (or none) and the script carries on.
# sounds (IPA recordings for data/sounds.csv): put the tab's gid here once the tab exists
# (the number after "gid=" in its address). Empty = skipped; the map works without it.
SOUNDS_GID=""
if [ -n "$SOUNDS_GID" ]; then
  if curl -sfL "https://docs.google.com/spreadsheets/d/$SHEET/export?format=csv&gid=$SOUNDS_GID" -o "$DATA/sounds.csv.part"; then
    mv "$DATA/sounds.csv.part" "$DATA/sounds.csv"
    rows=$(($(python3 -c "import csv,sys; print(sum(1 for _ in csv.reader(open(sys.argv[1], encoding='utf-8'))))" "$DATA/sounds.csv") - 1))
    echo "sounds.csv: $rows rows"
  else
    rm -f "$DATA/sounds.csv.part"
    echo "Could not download the sounds tab (gid $SOUNDS_GID); sounds.csv is unchanged." >&2
  fi
else
  echo "sounds.csv: skipped (no gid for the sounds tab yet; set SOUNDS_GID in this script)"
fi
