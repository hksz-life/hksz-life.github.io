"""Generate SEO assets (public/robots.txt, public/sitemap.xml, public/guide.html) from live map data."""
import datetime
import html
import json
import pathlib

BASE_URL = "https://hksz-life.github.io"
ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "public" / "data"
PUBLIC = ROOT / "public"

EXCLUDED_SPOT_CATS = {"超市", "商场", "医院", "校园设施"}
CLOSED_STATUSES = {"closed", "ended", "paused"}
CAT_ORDER = ["吃喝探店", "咖啡甜品", "艺术看展", "户外自然", "机位与拍照", "酒吧饮品", "旅行", "待分类"]
CLIMB_ZH = {"flat": "平路", "moderate": "缓坡/阶梯", "steep": "陡坡爬升"}


def write_robots() -> None:
    content = (
        "User-agent: *\n"
        "Allow: /\n"
        "Disallow: /data/\n\n"
        f"Sitemap: {BASE_URL}/sitemap.xml\n"
    )
    (PUBLIC / "robots.txt").write_text(content, encoding="utf-8")


def write_sitemap(today: str) -> None:
    content = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        "  <url>\n"
        f"    <loc>{BASE_URL}/</loc>\n"
        f"    <lastmod>{today}</lastmod>\n"
        "    <changefreq>weekly</changefreq>\n"
        "    <priority>1.0</priority>\n"
        "  </url>\n"
        "  <url>\n"
        f"    <loc>{BASE_URL}/guide.html</loc>\n"
        f"    <lastmod>{today}</lastmod>\n"
        "    <changefreq>weekly</changefreq>\n"
        "    <priority>0.9</priority>\n"
        "  </url>\n"
        "</urlset>\n"
    )
    (PUBLIC / "sitemap.xml").write_text(content, encoding="utf-8")


def render_route_items(routes: list[dict]) -> str:
    items = []
    for r in routes:
        rid = html.escape(str(r.get("id", "")), quote=True)
        title = html.escape(str(r.get("title", "")))
        desc = html.escape(str(r.get("description", "")))
        cat = html.escape(str((r.get("categories") or ["路线"])[0]))
        dist_m = r.get("distance")
        dist_str = f"{dist_m / 1000:.1f} km" if isinstance(dist_m, (int, float)) else ""
        walk_min = r.get("walkingMinutes")
        walk_str = f" · 步行 {walk_min} 分钟" if isinstance(walk_min, (int, float)) else ""
        climb = CLIMB_ZH.get(str(r.get("climbLevel", "")), "")
        climb_str = f" · {climb}" if climb else ""
        meta = f"{cat}{(' · ' + dist_str) if dist_str else ''}{walk_str}{climb_str}"
        items.append(
            f'<li class="card"><a href="./?route={rid}"><strong>{title}</strong></a>'
            f'<div class="meta">{html.escape(meta)}</div>'
            f"<p>{desc}</p></li>"
        )
    return "\n".join(items)


def render_city_spots(spots: list[dict]) -> str:
    by_cat: dict[str, list[dict]] = {}
    for s in spots:
        by_cat.setdefault(str(s.get("category") or "待分类"), []).append(s)

    ordered_cats = [c for c in CAT_ORDER if c in by_cat] + [c for c in by_cat if c not in CAT_ORDER]
    blocks = []
    for cat in ordered_cats:
        group = by_cat[cat]
        lis = []
        for s in group:
            sid = html.escape(str(s.get("id", "")), quote=True)
            name = html.escape(str(s.get("name", "")))
            addr = html.escape(str(s.get("address", "")))
            cuisines = [str(c) for c in (s.get("foodCuisines") or []) if c]
            tag_html = f'<span class="tag">{html.escape(" / ".join(cuisines[:3]))}</span>' if cuisines else ""
            addr_html = f'<small>{addr}</small>' if addr else ""
            lis.append(f'<li><a href="./?spot={sid}">{name}</a> {tag_html}{addr_html}</li>')
        blocks.append(
            f'<div class="cat-block"><h3>{html.escape(cat)} <small>({len(group)})</small></h3>'
            f'<ul class="spot-list">{"".join(lis)}</ul></div>'
        )
    return "\n".join(blocks)


def write_guide(today: str) -> dict:
    routes = json.loads((DATA / "routes.json").read_text(encoding="utf-8"))
    spots = json.loads((DATA / "xhs-spots.json").read_text(encoding="utf-8"))
    metro = json.loads((DATA / "metro.geojson").read_text(encoding="utf-8"))

    hk_routes = [r for r in routes if r.get("city", "hk") != "sz"]
    sz_routes = [r for r in routes if r.get("city") == "sz"]

    active_spots = [
        s for s in spots
        if s.get("category") not in EXCLUDED_SPOT_CATS and s.get("status") not in CLOSED_STATUSES
    ]
    hk_spots = [s for s in active_spots if s.get("city") == "hk"]
    sz_spots = [s for s in active_spots if s.get("city") == "sz"]

    line_stations: dict[str, dict[str, int]] = {"hk": {}, "sz": {}}
    for feat in metro.get("features", []):
        pr = feat.get("properties") or {}
        city = pr.get("city", "hk")
        if pr.get("kind") == "line":
            line_stations.setdefault(city, {}).setdefault(str(pr.get("name", "")), 0)
    for feat in metro.get("features", []):
        pr = feat.get("properties") or {}
        if pr.get("kind") == "station":
            city = pr.get("city", "hk")
            for ln in str(pr.get("lineLabel", "")).split(" / "):
                ln = ln.strip()
                if ln in line_stations.get(city, {}):
                    line_stations[city][ln] += 1

    hk_metro_items = "".join(
        f"<li><strong>{html.escape(name)}</strong> <small>({cnt} 站)</small></li>"
        for name, cnt in line_stations["hk"].items()
    )
    sz_metro_items = "".join(
        f"<li><strong>{html.escape(name)}</strong> <small>({cnt} 站)</small></li>"
        for name, cnt in sorted(
            line_stations["sz"].items(),
            key=lambda kv: (int("".join(ch for ch in kv[0] if ch.isdigit()) or "999"), kv[0]),
        )
    )

    ld_json = json.dumps(
        {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "CollectionPage",
                    "name": "港深路线与精选去处目录 — 港深生活指南",
                    "url": f"{BASE_URL}/guide.html",
                    "inLanguage": "zh-Hans",
                    "dateModified": today,
                    "description": f"收录香港 {len(hk_routes)} 条、深圳 {len(sz_routes)} 条步行与山海徒步路线，以及 {len(active_spots)} 个活跃吃喝探店、咖啡甜品、艺术看展与户外去处索引。",
                },
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "港深生活指南地图", "item": f"{BASE_URL}/"},
                        {"@type": "ListItem", "position": 2, "name": "路线与去处目录", "item": f"{BASE_URL}/guide.html"},
                    ],
                },
            ],
        },
        ensure_ascii=False,
    )

    page = f"""<!doctype html>
<html lang="zh-Hans">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="theme-color" content="#176879" />
  <title>港深路线与去处完整目录 — 港深生活指南</title>
  <meta name="description" content="港深生活指南文字版完整目录：涵盖香港 {len(hk_routes)} 条与深圳 {len(sz_routes)} 条实测步行及徒步路线、{len(active_spots)} 个精选港深吃喝探店、咖啡甜品、看展与户外地点，以及 27 条港铁和深圳地铁线路概览。" />
  <link rel="canonical" href="{BASE_URL}/guide.html" />
  <link rel="icon" href="./favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="港深生活指南" />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:url" content="{BASE_URL}/guide.html" />
  <meta property="og:title" content="港深路线与去处完整目录 — 港深生活指南" />
  <meta property="og:description" content="浏览香港与深圳 {len(routes)} 条步行徒步路线、{len(active_spots)} 个精选去处与 27 条轨道交通线路，点击任意条目直达互动地图定位。" />
  <script type="application/ld+json">{ld_json}</script>
  <style>
    :root {{ --paper:#fffef8; --card:#ffffff; --tint:#f2f6f6; --line:#dce5e6; --text:#182b2e; --muted:#5f7275; --accent:#156474; }}
    * {{ box-sizing:border-box; }}
    body {{ margin:0; font-family:'Noto Sans SC','PingFang SC','Microsoft YaHei',system-ui,sans-serif; background:var(--paper); color:var(--text); line-height:1.65; }}
    a {{ color:var(--accent); text-decoration:none; }}
    a:hover {{ text-decoration:underline; }}
    header {{ position:sticky; top:0; z-index:5; background:rgba(255,254,248,.94); backdrop-filter:blur(12px); border-bottom:1px solid var(--line); }}
    .nav-inner {{ max-width:1040px; margin:0 auto; padding:12px 20px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }}
    .brand {{ font-size:17px; font-weight:700; color:var(--text); }}
    .jumps {{ display:flex; gap:14px; flex-wrap:wrap; font-size:13px; }}
    .cta {{ display:inline-flex; align-items:center; padding:7px 14px; border-radius:999px; background:var(--accent); color:#fff; font-size:13px; font-weight:600; }}
    .cta:hover {{ text-decoration:none; opacity:.92; }}
    main {{ max-width:1040px; margin:0 auto; padding:26px 20px 64px; }}
    .hero {{ background:var(--tint); border:1px solid var(--line); border-radius:14px; padding:20px 22px; margin-bottom:28px; }}
    .hero h1 {{ margin:0 0 8px; font-size:24px; }}
    .hero p {{ margin:0; color:var(--muted); font-size:14px; }}
    section {{ margin-top:34px; }}
    h2 {{ font-size:20px; margin:0 0 14px; padding-bottom:8px; border-bottom:1px solid var(--line); }}
    h2 small, h3 small {{ font-weight:500; color:var(--muted); font-size:13px; }}
    .route-grid {{ list-style:none; padding:0; margin:0; display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:12px; }}
    .card {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:13px 15px; }}
    .card strong {{ font-size:15px; color:var(--accent); }}
    .card .meta {{ font-size:12px; color:var(--muted); margin:4px 0 6px; }}
    .card p {{ margin:0; font-size:13px; color:var(--text); }}
    .cat-block {{ margin:18px 0 24px; }}
    .cat-block h3 {{ margin:0 0 10px; font-size:16px; }}
    .spot-list {{ list-style:none; padding:0; margin:0; display:grid; grid-template-columns:repeat(auto-fill,minmax(260px,1fr)); gap:8px 16px; }}
    .spot-list li {{ font-size:13.5px; padding:6px 0; border-bottom:1px dashed var(--line); }}
    .spot-list li small {{ display:block; font-size:11.5px; color:var(--muted); }}
    .tag {{ display:inline-block; font-size:11px; padding:0 6px; border-radius:999px; background:var(--tint); color:var(--muted); margin-left:4px; }}
    .metro-grid {{ list-style:none; padding:0; margin:0 0 18px; display:flex; flex-wrap:wrap; gap:8px; }}
    .metro-grid li {{ background:var(--card); border:1px solid var(--line); border-radius:999px; padding:5px 12px; font-size:13px; }}
    footer {{ border-top:1px solid var(--line); padding:20px; text-align:center; font-size:12px; color:var(--muted); }}
  </style>
</head>
<body>
  <header>
    <div class="nav-inner">
      <a class="brand" href="./">港深生活指南</a>
      <nav class="jumps" aria-label="目录跳转">
        <a href="#hk-routes">香港路线</a>
        <a href="#sz-routes">深圳路线</a>
        <a href="#hk-spots">香港去处</a>
        <a href="#sz-spots">深圳去处</a>
        <a href="#metro">港深地铁</a>
      </nav>
      <a class="cta" href="./">打开互动地图 →</a>
    </div>
  </header>
  <main>
    <div class="hero">
      <h1>港深生活指南 — 路线与精选去处目录</h1>
      <p>本页为港深互动漫游地图的文字索引，共收录 <strong>{len(routes)}</strong> 条步行及山海徒步路线、<strong>{len(active_spots)}</strong> 个活跃港深精选探店/咖啡/看展/户外去处，以及 <strong>{len(line_stations['hk']) + len(line_stations['sz'])}</strong> 条港铁与深圳地铁线路。点击任意条目即可直接跳转地图定位。</p>
    </div>

    <section id="hk-routes">
      <h2>香港步行与山海路线 <small>({len(hk_routes)} 条)</small></h2>
      <ul class="route-grid">
        {render_route_items(hk_routes)}
      </ul>
    </section>

    <section id="sz-routes">
      <h2>深圳步行与山海路线 <small>({len(sz_routes)} 条)</small></h2>
      <ul class="route-grid">
        {render_route_items(sz_routes)}
      </ul>
    </section>

    <section id="hk-spots">
      <h2>香港精选去处 <small>({len(hk_spots)} 处)</small></h2>
      {render_city_spots(hk_spots)}
    </section>

    <section id="sz-spots">
      <h2>深圳精选去处 <small>({len(sz_spots)} 处)</small></h2>
      {render_city_spots(sz_spots)}
    </section>

    <section id="metro">
      <h2>港铁与深圳地铁线路概览 <small>({len(line_stations['hk'])} 条港铁 + {len(line_stations['sz'])} 条深圳地铁)</small></h2>
      <h3>香港港铁</h3>
      <ul class="metro-grid">{hk_metro_items}</ul>
      <h3>深圳地铁</h3>
      <ul class="metro-grid">{sz_metro_items}</ul>
    </section>
  </main>
  <footer>
    港深生活指南 · <a href="./">返回互动地图</a> · 数据更新于 {today}
  </footer>
</body>
</html>
"""
    (PUBLIC / "guide.html").write_text(page, encoding="utf-8")
    return {
        "routes": len(routes),
        "hk_routes": len(hk_routes),
        "sz_routes": len(sz_routes),
        "active_spots": len(active_spots),
        "hk_spots": len(hk_spots),
        "sz_spots": len(sz_spots),
        "hk_lines": len(line_stations["hk"]),
        "sz_lines": len(line_stations["sz"]),
    }


def main() -> None:
    today = datetime.date.today().isoformat()
    write_robots()
    write_sitemap(today)
    stats = write_guide(today)
    print(f"Generated SEO assets ({today}): {stats}")


if __name__ == "__main__":
    main()
