"""Fuente de semilla local más cercana → public/api/<slug>.semillas.json (y campo «semilla» en cada zona de
public/api/<slug>.prioridades.json).

Ejecutar después de build_priority.py:  python3 scripts/build_seed.py [slug ...]   (por ahora solo "espada")

Para cada zona prioritaria (también las de reincendio) y cada especie arbórea que debería volver allí según la serie de
vegetación potencial (capa pot), busca el rodal NO quemado más cercano del Mapa Forestal de España (MFE50, capa del ICV
que ya usa build_data.py) donde esa especie es la principal (sp1) o acompaña con al menos un 20 % de ocupación (sp2/sp3):
  - no quemado = fuera del perímetro, o dentro con severidad «no quemado» (sev 1, isla sin quemar); también se descartan
    las partes que ardieron en incendios desde FIRES_SINCE (estadística de la Generalitat);
  - procedencia local: se prefiere el mismo grupo de sustrato (silíceo / calcáreo; IGME GEODE 1:50.000, imágenes filtradas
    como en build_data.py) y una altitud parecida (±300 m, Copernicus DEM). Si no hay ninguno así en el radio de búsqueda,
    se da el más cercano y se marca (estricto = false);
  - radio de búsqueda: BUFFER_KM alrededor del perímetro (el MFE se pide fuera de la rejilla del incendio).
El MFE es anterior al incendio: los rodales hay que comprobarlos en campo. Cálculo propio de Fénix, no oficial.

Para añadir otro incendio: entrada en SEED_FIRES. Con "src": "gva" se usan los servicios del ICV (Comunitat Valenciana);
para incendios con fuentes nacionales habría que leer el MFE50 por provincias del MITECO (campos distintos), igual que
build_data.py, y continuar todas las capas entre comunidades.
"""
import gzip
import io
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter

import geopandas as gpd
import numpy as np
import rasterio
import shapely
import shapely.ops
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from shapely.geometry import Point, shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
GVA = "https://carto.icv.gva.es/arcgis/rest/services/tm_medio_ambiente/"
MUNI = "https://carto.icv.gva.es/arcgis/rest/services/0105_delimitaciones/0105_Delimitaciones/MapServer/0/query"
IGME = "https://mapas.igme.es/gis/rest/services/Cartografia_Geologica/IGME_Geode_50/MapServer/export"
DEM = "https://copernicus-dem-30m.s3.amazonaws.com/{0}/{0}.tif"

SEED_FIRES = {
    # dir: carpeta en public/; raw: subcarpeta de data-raw/; year: año del incendio
    "espada": {"dir": "", "raw": "", "src": "gva", "year": 2026, "buffer_km": 20,
               # teselas del Copernicus DEM que cubren el radio de búsqueda (las de solo mar no existen: se saltan)
               "dem": ["N39_00_W001_00", "N40_00_W001_00", "N39_00_E000_00", "N40_00_E000_00"]},
}
BUFFER_KM = 20
FIRES_SINCE = 2011          # incendios desde este año: se descartan como fuente (arbolado joven o rebrotando)
ALT_TOL = 300               # ± m
MIN_STAND_HA = 0.5          # fragmentos no quemados más pequeños no cuentan
SMALL_HA = 2                # rodales pequeños: se prefieren otros algo más lejanos (ver nearest)
MIN_OCC = 2                 # ocupación mínima (décimas) de una especie acompañante (sp2, sp3)
GRID_M = 50                 # resolución de sustrato y altitud de los rodales (m sobre el terreno)

# Especies arbóreas que se pueden recoger, por clase de vegetación potencial (POT en build_data.py; especies de la serie
# en public/series.js). Solo las que el MFE registra como especie arbórea: la coscoja (Q. coccifera), el lentisco o el
# madroño son matorral para el MFE y no tienen rodales. La encina del MFE («Quercus ilex») incluye la carrasca
# (Q. ilex subsp. rotundifolia = Q. rotundifolia). Los pinos no están en las series: se añaden solo en las zonas de
# reincendio donde había pinar (ahí el pinar inmaduro no tiene banco de semillas y puede plantearse resembrarlo).
# (clave de especie, nombre en el MFE (sp*_nom_ifn), nombre científico, nombre común, silicícola estricta)
SPECIES = {
    "suber": ("Quercus suber", "Quercus suber", "alcornoque", True),
    "rotundifolia": ("Quercus ilex", "Quercus rotundifolia", "carrasca o encina", False),
    "faginea": ("Quercus faginea", "Quercus faginea", "quejigo o roble valenciano", False),
    "pyrenaica": ("Quercus pyrenaica", "Quercus pyrenaica", "melojo", True),
    "ceratonia": ("Ceratonia siliqua", "Ceratonia siliqua", "algarrobo", False),
    "olea": ("Olea europaea", "Olea europaea var. sylvestris", "acebuche", False),
    "thurifera": ("Juniperus thurifera", "Juniperus thurifera", "sabina albar", False),
    "pinaster": ("Pinus pinaster", "Pinus pinaster", "pino rodeno", True),
    "halepensis": ("Pinus halepensis", "Pinus halepensis", "pino carrasco", False),
}
POT_SPECIES = {
    1: ["suber", "rotundifolia"],                 # 23b alcornocal
    2: ["rotundifolia", "ceratonia", "olea"],     # 27c carrascal termomediterráneo (el algarrobal/acebuchal es su etapa)
    3: ["rotundifolia"],                          # 22b carrascal mesomediterráneo
    4: ["rotundifolia", "thurifera"],             # 22a
    5: ["thurifera"],                             # 15b
    9: ["rotundifolia"], 10: ["rotundifolia"],    # 24a, 24c
    11: ["pyrenaica"], 13: ["pyrenaica"],         # 18a, 18h
    15: ["faginea", "rotundifolia"],              # 19c quejigar
}
VEG_PINE = {2: "pinaster", 3: "halepensis"}     # leyenda veg de build_data.py
SUB_GROUP = {1: "silíceo", 2: "calcáreo", 3: "calcáreo", 6: "calcáreo"}   # 0, 4, 5: indeterminado (casa con todo)
SUB_NAME = {0: "sin datos", 1: "silíceo (rodeno)", 2: "calizo, dolomítico o margoso", 3: "arcillas y yesos",
            4: "fondo de valle / rambla", 5: "depósitos de ladera", 6: "detrítico terciario"}

# Clases de sustrato del IGME: mismas reglas (y mismo orden) que GEO_RULES en build_data.py, sin el macizo hercínico.
# Si cambian allí, cambiarlas aquí.
SILICEO = ("arenisc", "argilit", "pizarra", "cuarc", "arenas y cantos")
DETRIT = ("arenisc", "conglomerad", "arcilla", "lutit", "arenas y cantos", "limo")
CENOZOICO = ("PALEOCENO", "EOCENO", "OLIGOCENO", "MIOCENO", "PLIOCENO", "PLEISTOCENO", "HOLOCENO", "PALEOGENO", "PALEÓGENO",
             "NEOGENO", "NEÓGENO", "CUATERNARIO", "DANIENSE", "THANETIENSE", "YPRESIENSE", "LUTECIENSE", "BARTONIENSE",
             "PRIABONIENSE", "RUPELIENSE", "CHATTIENSE", "AQUITANIENSE", "BURDIGALIENSE", "LANGHIENSE", "SERRAVALLIENSE",
             "TORTONIENSE", "MESINIENSE", "ZANCLIENSE", "PIACENZIENSE", "GELASIENSE", "AGENIENSE", "ARVERNIENSE",
             "SUEVIENSE", "RAMBLIENSE", "ARAGONIENSE", "VALLESIENSE", "TUROLIENSE", "RUSCINIENSE", "VILLAFRANQUIENSE")
_like = lambda w: f"LOWER(DESC_UNIT) LIKE '%{w}%'"
_any = lambda ws: "(" + " OR ".join(_like(w) for w in ws) + ")"
GEO_RULES = [
    (0, f"{_like('masa')} AND {_like('agua')}"),
    (4, _any(["fondos de valle", "rambla", "aluvial", "endorreic"])),
    (3, _like("yeso")),
    (5, _any(["coluvi", "glacis", "abanico", "terraza", "conos", "playa", "albufera", "cord_n", "canchal"])),
    (6, "(" + " OR ".join(f"UPPER(NAME_EDA1) LIKE '%{e}%'" for e in CENOZOICO) + f") AND {_any(DETRIT)}"),
    (1, f"{_any(SILICEO)} AND NOT {_any(('calizas',))} AND NOT {_like('marga')}"),
]

AVISOS = [
    "El Mapa Forestal de España es anterior al incendio y puede estar desactualizado (cortas, otros incendios, cambios de uso): "
    "comprueba en campo que el rodal existe y que los árboles dan fruto.",
    "Recoger semilla dentro de un Parque Natural necesita autorización de su dirección; en terreno privado, permiso del propietario; "
    "en monte público, de la administración forestal.",
    "La semilla para repoblar debe ser de procedencia local (región de procedencia de la especie, RD 289/2003). "
    "Consulta al Parque Natural o al Banc de Llavors Forestals de la Generalitat (CIEF) antes de recoger o sembrar.",
    "Las bellotas de alcornoque y carrasca maduran de octubre a enero; no aguantan la desecación: siémbralas pronto "
    "(o guárdalas frescas y en frío unas semanas como mucho).",
]


def log(*a):
    print(*a, flush=True)


def get_json(url, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=300) as r:
                return json.load(r)
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(10 * (i + 1))


def arcgis(path, base, bbox, fields="*", page=1000, paginate=True):
    """Consulta ArcGIS REST (GeoJSON, EPSG:4326) dentro del bbox, cacheada en data-raw/."""
    if not os.path.exists(path):
        log("  descargando", os.path.basename(path))
        feats, off = [], 0
        while True:
            q = dict(where="1=1", geometry=",".join(f"{v:.4f}" for v in bbox), geometryType="esriGeometryEnvelope", inSR=4326,
                     spatialRel="esriSpatialRelIntersects", outFields=fields, outSR=4326, f="geojson")
            if paginate:
                q.update(resultOffset=off, resultRecordCount=page)
            d = get_json(base + "?" + urllib.parse.urlencode(q))
            if "error" in d:
                raise RuntimeError(f"{base}: {d['error']}")
            fs = d.get("features", [])
            feats += fs
            if not paginate or len(fs) < page:
                break
            off += page
        with open(path, "w") as f:
            json.dump({"type": "FeatureCollection", "features": feats}, f)
    g = gpd.read_file(path)
    return (g.set_crs(4326) if g.crs is None else g) if len(g) else gpd.GeoDataFrame(geometry=[], crs=4326)


EFFIS = "https://maps.effis.emergency.copernicus.eu/effis"


def previous_fires(raw, cfg, bbox):
    """Incendios desde FIRES_SINCE en el radio de búsqueda: estadística de la Generalitat (ICV) y, desde 2016, EFFIS
    (Copernicus, incendios de ≥ ~30 ha). Si el servicio del ICV no responde, se usa lo cacheado por build_data.py
    (solo cubre el bbox del incendio) y se avisa."""
    out, gva_ok = [], True
    layers = {1993 + i: 1 + i for i in range(28)}
    layers.update({2021: 101, 2022: 102, 2023: 120, 2024: 121})
    for y, lid in layers.items():
        if not FIRES_SINCE <= y < cfg["year"]:
            continue
        try:
            if not gva_ok and not os.path.exists(os.path.join(raw, f"incendios_{y}.geojson")):
                raise RuntimeError("servicio caído")
            g = arcgis(os.path.join(raw, f"incendios_{y}.geojson"), GVA + f"prevencion_de_incendios/MapServer/{lid}/query", bbox)
        except Exception as ex:
            gva_ok = False
            old = os.path.join(ROOT, "data-raw", cfg["raw"], f"gva_incendios_{y}.geojson")
            log(f"  AVISO: incendios {y} del ICV no disponibles ({ex}); {'se usa la caché del bbox del incendio' if os.path.exists(old) else 'sin datos'}")
            g = gpd.read_file(old) if os.path.exists(old) else gpd.GeoDataFrame(geometry=[], crs=4326)
        if len(g):
            out.append(g.to_crs(4326).geometry)
    w, s_, e, n = bbox
    for y in range(max(2016, FIRES_SINCE), cfg["year"]):
        path = os.path.join(raw, f"effis_{y}.gml")
        if not os.path.exists(path):
            q = dict(service="WFS", version="1.1.0", request="GetFeature", typename=f"ms:modis.ba.poly.{y}",
                     bbox=f"{s_},{w},{n},{e},EPSG:4326")
            with urllib.request.urlopen(EFFIS + "?" + urllib.parse.urlencode(q), timeout=600) as r, open(path, "wb") as f:
                f.write(r.read())
        if b"featureMember" not in open(path, "rb").read():
            continue
        g = gpd.read_file(path).set_crs(4326, allow_override=True)
        # GML de EFFIS (WFS 1.1, EPSG:4326) en orden lat/lon: se intercambian los ejes (como en build_data.py)
        out.append(g.geometry.map(lambda geom: shapely.ops.transform(lambda x, y_: (y_, x), geom)))
    return out


def merc(lat, lon):
    R = 6378137.0
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def build(slug):
    cfg = SEED_FIRES[slug]
    raw = os.path.join(ROOT, "data-raw", cfg["raw"], "semillas")
    os.makedirs(raw, exist_ok=True)
    ddir = os.path.join(PUB, cfg["dir"], "data")
    buf_km = cfg.get("buffer_km", BUFFER_KM)

    # ------------------------------------------------------------------ rejilla del incendio
    meta = json.load(open(os.path.join(ddir, "meta.json")))
    W, H = meta["width"], meta["height"]
    N = W * H
    b = np.frombuffer(gzip.open(os.path.join(ddir, "grid.bin.gz")).read(), np.uint8)
    G = {k: b[i * N:(i + 1) * N].reshape(H, W) for i, k in enumerate(meta["layers"])}
    (s, w), (n, e) = meta["bounds"]
    x0, y0 = merc(s, w)
    x1, y1 = merc(n, e)
    T = from_origin(x0, y1, (x1 - x0) / W, (y1 - y0) / H)
    # quemado = dentro del perímetro con cualquier severidad salvo «no quemado» (sev 1); sin dato (0) cuenta como quemado
    burned = ((G["inside"] == 1) & (G["sev"] != 1)).astype("uint8")
    bpolys = [shape(g) for g, v in shapes(burned, mask=burned == 1, transform=T) if v == 1]
    burned_g = gpd.GeoSeries(bpolys, crs=3857).to_crs(25830).buffer(0).union_all()
    log(f"{slug}: área quemada (rejilla, sin islas no quemadas) {burned_g.area / 1e4:,.0f} ha")

    perim = gpd.read_file(os.path.join(ddir, "perimetro.geojson")).to_crs(25830).union_all()
    search = perim.buffer(buf_km * 1000)
    bbox = gpd.GeoSeries([search], crs=25830).to_crs(4326).total_bounds  # w, s, e, n

    # ------------------------------------------------------------------ capas vectoriales del radio de búsqueda
    if cfg["src"] != "gva":
        raise SystemExit(f"{slug}: solo está implementada la fuente 'gva' (ICV)")
    fields = "objectid,tipestr_definicion,especie,fccarb,o1,o2,o3,sp1_nom_ifn,sp2_nom_ifn,sp3_nom_ifn"
    mfe = arcgis(os.path.join(raw, "mfe50.geojson"), GVA + "forestal/MapServer/41/query", bbox, fields)
    montes = arcgis(os.path.join(raw, "montes.geojson"), GVA + "forestal/MapServer/25/query", bbox)
    pn = arcgis(os.path.join(raw, "parque_natural.geojson"), GVA + "espacios_protegidos/MapServer/10/query", bbox, "nombre")
    muni = arcgis(os.path.join(raw, "municipios.geojson"), MUNI, bbox, "nom_mun", paginate=False)
    prev = previous_fires(raw, cfg, bbox)
    prev = [p for p in prev if len(p)]
    prev_g = gpd.GeoSeries(gpd.pd.concat(prev), crs=4326).to_crs(25830).buffer(0).union_all() if prev else None
    # el radio debe quedar dentro de la Comunitat Valenciana (fuente ICV); si no, habría que añadir el MFE de la otra comunidad
    cv = muni.to_crs(25830).buffer(0).union_all()
    fuera = search.difference(cv.buffer(200))
    land_out = fuera.area / 1e6
    fb = gpd.GeoSeries([fuera], crs=25830).to_crs(4326).explode()
    for g in fb[fb.to_crs(25830).area > 1e6]:
        log(f"    fuera de la CV: {g.area * 1e4:,.0f} (aprox. km²) en {[round(v, 2) for v in g.bounds]}")
    log(f"  radio de búsqueda {buf_km} km; superficie fuera de los municipios valencianos (mar incluido): {land_out:,.0f} km²")

    # ------------------------------------------------------------------ rodales candidatos
    mfe = mfe.to_crs(25830)
    mfe["geometry"] = mfe.geometry.buffer(0)
    mfe = mfe[mfe.intersects(search)].reset_index(drop=True)
    rows = []
    for _, r in mfe.iterrows():
        sp = [(r.get(f"sp{i}_nom_ifn"), int(r.get(f"o{i}") or 0)) for i in (1, 2, 3)]
        sp = [(a.strip(), o) for a, o in sp if isinstance(a, str) and a.strip()]
        keys = []
        for k, (mfe_name, *_rest) in SPECIES.items():
            for j, (a, o) in enumerate(sp):
                if a == mfe_name and (j == 0 or o >= MIN_OCC):
                    keys.append((k, j == 0))
                    break
        if not keys:
            continue
        rows.append({"objectid": int(r.objectid), "keys": keys, "sp": sp, "fcc": int(r.get("fccarb") or 0),
                     "tipo": r.get("tipestr_definicion"), "geometry": r.geometry})
    st = gpd.GeoDataFrame(rows, geometry="geometry", crs=25830)
    log(f"  {len(st)} teselas del MFE con alguna especie objetivo")
    # se quita lo quemado ahora y en incendios desde FIRES_SINCE
    total_before = st.area.sum()
    st["geometry"] = st.geometry.difference(burned_g)
    if prev_g is not None:
        st["geometry"] = st.geometry.difference(prev_g)
    st["geometry"] = st.geometry.intersection(search)

    def drop_small(g):
        parts = [p for p in getattr(g, "geoms", [g]) if p.geom_type == "Polygon" and p.area >= MIN_STAND_HA * 1e4]
        return shapely.MultiPolygon(parts) if parts else None
    st["geometry"] = st.geometry.map(drop_small)
    st = st[st.geometry.notna()].reset_index(drop=True)
    log(f"  {len(st)} rodales no quemados ({st.area.sum() / 1e4:,.0f} de {total_before / 1e4:,.0f} ha)")
    st["isla"] = st.geometry.intersection(perim).area >= 0.5 * st.area  # isla no quemada: sobre todo dentro del perímetro

    # ------------------------------------------------------------------ sustrato (IGME) y altitud (DEM) a 50 m
    sb = gpd.GeoSeries([search], crs=25830).to_crs(3857).total_bounds
    lat_c = (bbox[1] + bbox[3]) / 2
    res = GRID_M / math.cos(math.radians(lat_c))
    GW, GH = int(math.ceil((sb[2] - sb[0]) / res)), int(math.ceil((sb[3] - sb[1]) / res))
    GT = from_origin(sb[0], sb[3], res, res)
    sub_p = os.path.join(raw, "igme_sustrato_img.npz")
    if not os.path.exists(sub_p):
        log(f"  sustrato desde imágenes del IGME ({GW}×{GH} a {GRID_M} m)")
        ext = f"{sb[0]},{sb[3] - GH * res},{sb[0] + GW * res},{sb[3]}"

        def mask(where):
            q = dict(bbox=ext, bboxSR=3857, imageSR=3857, size=f"{GW},{GH}", format="png32", transparent="true",
                     f="image", layers="show:8", layerDefs=json.dumps({"8": where}), dpi=96)
            prev_a = None
            for i in range(8):  # cada máscara se pide hasta que dos respuestas coinciden (como en build_data.py)
                try:
                    with urllib.request.urlopen(IGME + "?" + urllib.parse.urlencode(q), timeout=300) as r:
                        a = np.array(Image.open(io.BytesIO(r.read())).convert("RGBA"))[..., 3] > 127
                except Exception:
                    time.sleep(15 * (i + 1))
                    continue
                if prev_a is not None and (a == prev_a).mean() > 0.999:
                    return a
                prev_a = a
            raise RuntimeError(f"IGME: imágenes inconsistentes para {where}")
        out = np.where(mask("1=1"), 2, 0).astype("uint8")
        for code, where in reversed(GEO_RULES):
            out[mask(where)] = code
        np.savez_compressed(sub_p, sub=out)
    subg = np.load(sub_p)["sub"]
    dem_p = os.path.join(raw, "dem.npz")
    if not os.path.exists(dem_p):
        log("  altitud (Copernicus DEM)")
        dem = np.full((GH, GW), np.nan, "float32")
        for t in cfg["dem"]:
            name = f"Copernicus_DSM_COG_10_{t}_DEM"
            try:
                with rasterio.open("/vsicurl/" + DEM.format(name)) as src, WarpedVRT(
                        src, crs="EPSG:3857", transform=GT, width=GW, height=GH, resampling=Resampling.average) as v:
                    a = v.read(1, masked=True).filled(np.nan).astype("float32")
            except Exception as ex:
                log(f"    {name}: sin datos ({type(ex).__name__})")
                continue
            dem = np.where(np.isnan(dem), a, dem)
        np.savez_compressed(dem_p, dem=dem)
    demg = np.load(dem_p)["dem"]

    # sustrato y altitud de cada rodal (mayoría y mediana en la rejilla de 50 m)
    st3 = st.to_crs(3857)
    lab = rasterize([(g, i + 1) for i, g in enumerate(st3.geometry)], out_shape=(GH, GW), transform=GT, dtype="int32", all_touched=True)
    subs, elevs = [], []
    for i in range(len(st)):
        m = lab == i + 1
        if not m.any():  # rodal más pequeño que una celda
            c = st3.geometry.iloc[i].representative_point()
            col, row = ~GT * (c.x, c.y)
            m = np.zeros_like(lab, bool)
            m[min(GH - 1, int(row)), min(GW - 1, int(col))] = True
        sv = Counter(subg[m].tolist())
        sv.pop(0, None)
        subs.append(sv.most_common(1)[0][0] if sv else 0)
        ev = demg[m]
        ev = ev[~np.isnan(ev)]
        elevs.append(int(round(float(np.median(ev)))) if len(ev) else None)
    st["sub"], st["elev"] = subs, elevs

    # Parque Natural, monte público y municipio de cada rodal (parte de su superficie)
    pn = pn.to_crs(25830)
    montes = montes.to_crs(25830)
    muni = muni.to_crs(25830)

    def share(g, layer, name_fn, min_pct=20):
        hits = layer[layer.intersects(g)]
        best = None
        for _, r in hits.iterrows():
            pct = r.geometry.intersection(g).area / g.area * 100
            if pct >= min_pct and (best is None or pct > best[1]):
                best = (name_fn(r), pct)
        return best

    st["pn"] = [share(g, pn, lambda r: r.get("nombre")) for g in st.geometry]
    st["mup"] = [share(g, montes, lambda r: {"nombre": str(r.get("denominacion") or r.get("texto") or "").strip() or None,
                                             "numero": str(r.get("num_up") or "").strip() or None,
                                             "enclavado": r.get("cup") == "ENC"}) for g in st.geometry]
    st["mun"] = [(share(g, muni, lambda r: r.get("nom_mun"), 0) or (None,))[0] for g in st.geometry]
    st4 = st.to_crs(4326)

    def sp_txt(sp):
        return " · ".join(f"{a} ({o * 10} %)" for a, o in sp)

    rodales = []
    for i, r in st.iterrows():
        c = st4.geometry.iloc[i].representative_point()
        mup = r.mup[0] if r.mup and not r.mup[0]["enclavado"] else None
        rodales.append({
            "id": i, "especies": [k for k, _ in r["keys"]], "dominante": [k for k, d in r["keys"] if d],
            "mfe": sp_txt(r.sp), "fcc_arbolado_pct": r.fcc, "ha": round(r.geometry.area / 1e4, 1),
            "lat": round(c.y, 5), "lon": round(c.x, 5), "municipio": r.mun,
            "sustrato": int(r["sub"]), "altitud_m": r.elev, "isla_no_quemada": bool(r.isla),
            "parque_natural": r.pn[0] if r.pn else None,
            "monte_publico": ({"nombre": mup["nombre"], "numero": mup["numero"]} if mup else None),
        })

    # ------------------------------------------------------------------ zonas prioritarias
    prio_p = os.path.join(PUB, "api", f"{slug}.prioridades.json")
    prio = json.load(open(prio_p))
    zlists = [("zonas", prio["zonas"]), ("zonas_monte_publico", prio["zonas_monte_publico"])]
    zlists += [(f"municipio:{m}", z) for m, z in prio["zonas_por_municipio"].items()]
    rb = prio.get("reincendio") or {}
    zlists += [("reincendio", rb.get("zonas", [])), ("reincendio_monte_publico", rb.get("zonas_monte_publico", []))]
    zlists += [(f"reincendio_municipio:{m}", z) for m, z in (rb.get("zonas_por_municipio") or {}).items()]
    to_utm = gpd.GeoSeries([], crs=4326).to_crs(25830).crs
    sidx = st.sindex
    cache = {}

    def species_for(z, reburn):
        ks = []
        tot = sum(p["ha"] for p in z["vegetacion_potencial"]) or 1
        for p in z["vegetacion_potencial"]:
            if p["ha"] >= 0.15 * tot or p is z["vegetacion_potencial"][0]:
                ks += [k for k in POT_SPECIES.get(p["clave"], []) if k not in ks]
        if reburn:
            vtot = sum(v["ha"] for v in z["vegetacion_antes"]) or 1
            for v in z["vegetacion_antes"]:
                k = VEG_PINE.get(v["clave"])
                if k and v["ha"] >= 0.15 * vtot and k not in ks:
                    ks.append(k)
            # bosque mixto pino + frondosas (veg 4): el pino depende del sustrato
            if any(v["clave"] == 4 and v["ha"] >= 0.15 * vtot for v in z["vegetacion_antes"]):
                main_sub = z["sustrato"][0]["clave"] if z["sustrato"] else 0
                k = "pinaster" if main_sub == 1 else "halepensis"
                if k not in ks:
                    ks.append(k)
        return ks

    def nearest(z, key):
        p = gpd.GeoSeries([Point(z["lon"], z["lat"])], crs=4326).to_crs(to_utm).iloc[0]
        zsub = z["sustrato"][0]["clave"] if z["sustrato"] else 0
        zgrp = SUB_GROUP.get(zsub)
        cand = [i for i, r in enumerate(rodales) if key in r["especies"]]
        if not cand:
            return None
        best = {}
        for i in cand:
            r = rodales[i]
            d = st.geometry.iloc[i].distance(p)
            sgrp = SUB_GROUP.get(r["sustrato"])
            sub_ok = zgrp is None or sgrp is None or sgrp == zgrp
            alt_ok = r["altitud_m"] is None or abs(r["altitud_m"] - z["altitud_m"]) <= ALT_TOL
            # preferencia: estricto (sustrato y altitud) > solo uno > ninguno; a igualdad, dominante y luego distancia
            dom = key in r["dominante"]
            for lvl, ok in (("estricto", sub_ok and alt_ok), ("cualquiera", True)):
                if ok:
                    # una tesela donde domina gana a otra acompañante hasta 300 m más cerca; los fragmentos de menos de
                    # 2 ha (pocos árboles, más variación genética perdida) ceden ante uno mayor hasta 500 m más lejos
                    rank = d - (300 if dom else 0) + (500 if r["ha"] < SMALL_HA else 0)
                    if lvl not in best or rank < best[lvl][0]:
                        best[lvl] = (rank, i, d, sub_ok, alt_ok)
        lvl = "estricto" if "estricto" in best else "cualquiera"
        _, i, d, sub_ok, alt_ok = best[lvl]
        r = rodales[i]
        q = shapely.ops.nearest_points(st.geometry.iloc[i], p)[0]
        ql = gpd.GeoSeries([q], crs=25830).to_crs(4326).iloc[0]
        sci, common = SPECIES[key][1], SPECIES[key][2]
        motivo = []
        if not sub_ok:
            motivo.append(f"sustrato distinto ({SUB_NAME[r['sustrato']]} frente a {SUB_NAME[zsub]})")
        if not alt_ok:
            motivo.append(f"altitud distinta ({r['altitud_m']} m frente a {z['altitud_m']} m)")
        return {
            "especie": sci, "nombre_comun": common, "rodal": r["id"],
            "distancia_km": round(d / 1000, 1), "lat": round(ql.y, 5), "lon": round(ql.x, 5),
            "ha": r["ha"], "mfe": r["mfe"], "dominante": key in r["dominante"],
            "sustrato": SUB_NAME[r["sustrato"]], "altitud_m": r["altitud_m"], "municipio": r["municipio"],
            "isla_no_quemada": r["isla_no_quemada"], "parque_natural": r["parque_natural"],
            "monte_publico": r["monte_publico"], "estricto": lvl == "estricto",
            "aviso": (None if lvl == "estricto" else
                      f"No hay ningún rodal con el mismo sustrato y ±{ALT_TOL} m de altitud en {buf_km} km: es el más cercano, "
                      f"con {' y '.join(motivo)}."),
        }

    zonas_out = []
    for lname, zs in zlists:
        reburn = lname.startswith("reincendio")
        for z in zs:
            key_z = (z["lat"], z["lon"])
            if key_z not in cache:
                ks = species_for(z, reburn)
                cache[key_z] = [x for x in (nearest(z, k) for k in ks) if x] + \
                               [{"especie": SPECIES[k][1], "nombre_comun": SPECIES[k][2], "rodal": None,
                                 "aviso": f"Sin rodales no quemados de {SPECIES[k][2]} en el MFE en {buf_km} km."}
                                for k in ks if not any(k in r["especies"] for r in rodales)]
                zonas_out.append({"lat": z["lat"], "lon": z["lon"], "municipio": z["municipio"], "altitud_m": z["altitud_m"],
                                  "sustrato": z["sustrato"][0]["nombre"] if z["sustrato"] else None,
                                  "potencial": z["vegetacion_potencial"][0]["nombre"] if z["vegetacion_potencial"] else None,
                                  "listas": [], "semilla": cache[key_z]})
            zo = next(x for x in zonas_out if (x["lat"], x["lon"]) == key_z)
            if lname not in zo["listas"]:
                zo["listas"].append(lname)
            # en prioridades.json: la misma información, sin repetir lo que ya está en la zona
            z["semilla"] = [{k: v for k, v in x.items() if k not in ("rodal",)} for x in cache[key_z]]
    with open(prio_p, "w") as fh:
        json.dump(prio, fh, ensure_ascii=False, separators=(",", ":"))

    # ------------------------------------------------------------------ rodales para el mapa (simplificados)
    used = {x["rodal"] for zo in zonas_out for x in zo["semilla"] if x.get("rodal") is not None}
    simp = st4.geometry.simplify(0.0001, preserve_topology=True)
    feats = []
    for i, r in enumerate(rodales):
        # los pinares solo se usan en zonas de reincendio y son muchísimos (pino carrasco): solo los que salen en alguna zona
        if i not in used and not (set(r["especies"]) - {"pinaster", "halepensis"}):
            continue
        g = simp.iloc[i]
        if g.is_empty:
            continue
        gj = json.loads(json.dumps(shapely.geometry.mapping(g)))

        def rnd(o):
            return [rnd(x) for x in o] if isinstance(o, (list, tuple)) and o and isinstance(o[0], (list, tuple)) else [round(o[0], 4), round(o[1], 4)]
        gj["coordinates"] = rnd(gj["coordinates"])
        feats.append({"type": "Feature", "geometry": gj, "properties": {**r, "zona": i in used}})
    # la web calcula en el navegador el rodal más cercano a cualquier punto: solo con estos rodales
    out = {
        "slug": slug,
        "version": json.load(open(os.path.join(PUB, "version.json")))["version"],
        "generado": time.strftime("%Y-%m-%d"),
        "metodo": (f"Para cada zona prioritaria y cada especie arbórea de su vegetación potencial, el rodal no quemado más cercano del "
                   f"Mapa Forestal de España 1:50.000 (ICV) donde esa especie es la principal o acompaña con al menos un {MIN_OCC * 10} % "
                   f"de ocupación. No quemado: fuera del perímetro del incendio o dentro con severidad «no quemado» (isla), y sin arder "
                   f"en incendios desde {FIRES_SINCE}. Se buscan hasta {buf_km} km del perímetro, prefiriendo el mismo tipo de sustrato "
                   f"(silíceo o calcáreo, IGME GEODE 1:50.000) y una altitud parecida (±{ALT_TOL} m, Copernicus DEM); si no hay, el más "
                   "cercano, marcado. Distancia en línea recta desde el centro de la zona hasta el borde del rodal; la coordenada es el "
                   "punto del rodal más cercano. En las zonas de reincendio con pinar se añade el pino que había (rodeno o carrasco). "
                   "La coscoja, el lentisco y otros arbustos no tienen rodales en el MFE. Cálculo propio de Fénix, no oficial."),
        "avisos": AVISOS,
        "radio_km": buf_km, "tolerancia_altitud_m": ALT_TOL, "incendios_desde": FIRES_SINCE,
        "especies": {k: {"cientifico": v[1], "comun": v[2], "mfe": v[0]} for k, v in SPECIES.items()},
        "especies_por_potencial": {str(k): v for k, v in POT_SPECIES.items()},
        "sustratos": {str(k): v for k, v in SUB_NAME.items()},
        "grupos_sustrato": {str(k): v for k, v in SUB_GROUP.items()},
        "zonas": zonas_out,
        "rodales": {"type": "FeatureCollection", "features": feats},
    }
    path = os.path.join(PUB, "api", f"{slug}.semillas.json")
    with open(path, "w") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    cnt = Counter(k for r in rodales for k in r["especies"])
    log(f"  rodales por especie: {dict(cnt)}")
    log(f"  {len(zonas_out)} zonas → {path} ({os.path.getsize(path) / 1024:,.0f} KB)")


if __name__ == "__main__":
    for s_ in (sys.argv[1:] or SEED_FIRES):
        build(s_)
