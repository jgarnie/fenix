#!/usr/bin/env bash
# Publica los datos generados en el repo jgarnie/fenix-data (GitHub Pages).
# Sube un único commit que reemplaza al anterior, así el historial no acumula
# copias de grid.bin.gz ni de las imágenes cada vez que se regeneran.
#
#   public/data/        → vallduixo/data/
#   public/bejis/data/  → bejis/data/
#   public/tietar/data/ → tietar/data/
#   public/villanueva-de-viver/data/ → villanueva-de-viver/data/
# (con data/grid/, que se rehace aquí mismo con scripts/split_grid.py)
#
# Uso: scripts/publish_data.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPO="https://github.com/jgarnie/fenix-data.git"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# rejilla por capas para la web (data/grid/<capa>.bin.gz, la usa public/app.js): se regenera siempre desde el grid.bin.gz
# actual, así nunca se publican capas de una rejilla anterior. grid.bin.gz se publica igual (lo leen el MCP y los scripts).
python3 "$ROOT/scripts/split_grid.py"

mkdir -p "$TMP/vallduixo" "$TMP/bejis" "$TMP/tietar" "$TMP/villanueva-de-viver"
cp -R "$ROOT/public/data" "$TMP/vallduixo/data"
cp -R "$ROOT/public/bejis/data" "$TMP/bejis/data"
cp -R "$ROOT/public/tietar/data" "$TMP/tietar/data"
cp -R "$ROOT/public/villanueva-de-viver/data" "$TMP/villanueva-de-viver/data"
touch "$TMP/.nojekyll"
cat > "$TMP/README.md" <<'EOF'
# fenix-data

Datos de los mapas de [fenix](https://github.com/jgarnie/fenix), generados con `scripts/build_data.py`, `scripts/trees.py`,
`scripts/build_point.py` y `scripts/split_grid.py` (`data/grid/`: la rejilla capa a capa para la web) y publicados con `scripts/publish_data.sh`. Este repo solo guarda la última versión (un único commit).
EOF

cd "$TMP"
git init -q -b main
git add -A
git commit -q -m "Datos generados ($(date +%Y-%m-%d))"
git push -q --force "$REPO" main
echo "Publicado en https://jgarnie.github.io/fenix-data/"
