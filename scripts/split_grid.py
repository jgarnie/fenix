"""Rejilla por capas para la web: data/grid.bin.gz → data/grid/<capa>.bin.gz + data/grid/index.json.

La web (public/app.js) ya no descarga la rejilla entera al abrir un incendio (Tiétar: 13 MB comprimidos, 82 MB sin comprimir):
pide solo la máscara del área quemada (capa inside) y el resto de capas cuando hacen falta (al elegir una capa en la leyenda,
al consultar un punto, al filtrar por monte público o municipio…). Este script trocea la rejilla YA GENERADA, sin recalcular
nada ni descargar datos: cada capa (uint8, width*height bytes, en el orden de meta.json["layers"]) se guarda tal cual en su
propio gzip. data/grid/index.json repite version, generated, width, height y layers de meta.json (app.js comprueba que
coinciden; si no, o si faltan los ficheros, vuelve a grid.bin.gz) y el tamaño comprimido de cada capa.

grid.bin.gz se mantiene: lo usan el servidor MCP (mcp/src/core.js), build_point.py, build_priority.py, build_cube.py…

Uso: python3 scripts/split_grid.py [espada|bejis|tietar|villanueva-de-viver ...]   (sin argumentos: todos los que tengan datos)
Ejecutar después de build_data.py. publish_data.sh lo vuelve a ejecutar antes de publicar, así nunca se suben capas de una
rejilla anterior.
"""
import gzip
import hashlib
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = {"espada": "public/data", "bejis": "public/bejis/data", "tietar": "public/tietar/data",
        "villanueva-de-viver": "public/villanueva-de-viver/data"}


def split(key):
    d = os.path.join(ROOT, DIRS[key])
    src = os.path.join(d, "grid.bin.gz")
    if not os.path.exists(src):
        print(f"{key}: sin {src}, se omite")
        return
    meta = json.load(open(os.path.join(d, "meta.json"), encoding="utf-8"))
    n = meta["width"] * meta["height"]
    raw = gzip.open(src).read()
    if len(raw) != n * len(meta["layers"]):
        sys.exit(f"{key}: grid.bin.gz ({len(raw)} bytes) no corresponde a meta.json ({len(meta['layers'])} capas de {n} bytes)")
    out = os.path.join(d, "grid")
    tmp = out + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    sizes = {}
    for i, k in enumerate(meta["layers"]):
        p = os.path.join(tmp, f"{k}.bin.gz")
        with gzip.GzipFile(p, "wb", compresslevel=9, mtime=0) as f:  # mtime=0: mismo fichero si no cambia la capa
            f.write(raw[i * n:(i + 1) * n])
        sizes[k] = os.path.getsize(p)
    idx = {
        "version": meta.get("version"), "generated": meta.get("generated"),
        "width": meta["width"], "height": meta["height"], "layers": meta["layers"],
        "bytes": sizes, "grid_sha1": hashlib.sha1(open(src, "rb").read()).hexdigest(),
    }
    with open(os.path.join(tmp, "index.json"), "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    shutil.rmtree(out, ignore_errors=True)  # se sustituye entero (si cambia la lista de capas no quedan ficheros viejos)
    os.rename(tmp, out)
    print(f"{key}: {len(sizes)} capas, {sum(sizes.values()) / 1e6:.1f} MB (grid.bin.gz: {os.path.getsize(src) / 1e6:.1f} MB);"
          f" inside {sizes.get('inside', 0) / 1e3:.0f} KB")


if __name__ == "__main__":
    for k in sys.argv[1:] or list(DIRS):
        if k not in DIRS:
            sys.exit(f"Incendio desconocido: {k} (opciones: {', '.join(DIRS)})")
        split(k)
