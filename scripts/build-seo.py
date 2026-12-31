#!/usr/bin/env python3
"""Generate static SEO & GEO files (robots.txt, sitemap.xml, llms.txt, llms-full.txt, guide.html) from public/data/."""

import datetime
import html
import json
import pathlib
from collections import Counter
from urllib.parse import quote

BASE_URL = "https://hksz-life.github.io"
ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "public" / "data"
PUBLIC = ROOT / "public"

EXCLUDED_SPOT_CATS = {"超市", "商场", "医院", "校园设施"}
CLOSED_STATUSES = {"closed", "ended", "paused"}
STATUS_ZH = {"closed": "已结业", "ended": "已结束", "paused": "暂停营业", "seasonal": "季节性开放"}
CAT_ORDER = ["吃喝探店", "咖啡甜品", "艺术看展", "户外自然", "机位与拍照", "酒吧饮品", "旅行", "待分类"]
CLIMB_ZH = {"flat": "平路", "moderate": "缓坡/阶梯", "steep": "陡坡爬升"}
AI_BOTS = [
    "*",
    "OAI-SearchBot",
    "GPTBot",
    "ChatGPT-User",
    "PerplexityBot",
    "ClaudeBot",
    "Google-Extended",
    "Applebot-Extended",
    "Bingbot",
]


def clean_inline(val: object) -> str:
    return " ".join(str(val or "").split())


def select_representative_routes(routes: list[dict], limit: int) -> list[dict]:
    """Pick a category-diverse subset of routes in deterministic order."""
    picked: list[dict] = []
    seen_ids: set[str] = set()
    by_cat: dict[str, list[dict]] = {}
    for r in routes:
        cat = clean_inline((r.get("categories") or ["路线"])[0]) or "路线"
        by_cat.setdefault(cat, []).append(r)

    cats = list(by_cat.keys())
    idx = 0
    while len(picked) < limit and any(idx < len(by_cat[c]) for c in cats):
        for c in cats:
            if idx < len(by_cat[c]) and len(picked) < limit:
                r = by_cat[c][idx]
                rid = str(r.get("id", ""))
                if rid not in seen_ids:
                    picked.append(r)
                    seen_ids.add(rid)
        idx += 1
    return picked


def format_route_meta(r: dict) -> str:
    cat = clean_inline((r.get("categories") or ["路线"])[0]) or "路线"
    dist_m = r.get("distance")
    dist_str = f"{dist_m / 1000:.1f} km" if isinstance(dist_m, (int, float)) else ""
    walk_min = r.get("walkingMinutes")
    walk_str = f"步行 {walk_min} 分钟" if isinstance(walk_min, (int, float)) else ""
    climb = CLIMB_ZH.get(str(r.get("climbLevel", "")), "")
    parts = [p for p in (cat, dist_str, walk_str, climb) if p]
    return " · ".join(parts)


def write_robots() -> None:
    blocks = []
    for bot in AI_BOTS:
        blocks.append(
            f"User-agent: {bot}\n"
            "Allow: /\n"
            "Allow: /guide.html\n"
            "Allow: /llms.txt\n"
            "Allow: /llms-full.txt\n"
            "Disallow: /data/"
        )
    content = "\n\n".join(blocks) + f"\n\nSitemap: {BASE_URL}/sitemap.xml\n"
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


def load_dataset() -> dict:
    routes = json.loads((DATA / "routes.json").read_text(encoding="utf-8"))
    spots = json.loads((DATA / "xhs-spots.json").read_text(encoding="utf-8"))
    metro = json.loads((DATA / "metro.geojson").read_text(encoding="utf-8"))

    hk_routes = [r for r in routes if r.get("city", "hk") != "sz"]
    sz_routes = [r for r in routes if r.get("city") == "sz"]

    closed_spots = [s for s in spots if s.get("status") in CLOSED_STATUSES]
    active_spots = [
        s for s in spots
        if s.get("category") not in EXCLUDED_SPOT_CATS and s.get("status") not in CLOSED_STATUSES
    ]
    hk_spots = [s for s in active_spots if s.get("city") == "hk"]
    sz_spots = [s for s in active_spots if s.get("city") == "sz"]

    line_stations: dict[str, dict[str, int]] = {"hk": {}, "sz": {}}
    station_counts = {"hk": 0, "sz": 0}
    for feat in metro.get("features", []):
        pr = feat.get("properties") or {}
        city = pr.get("city", "hk")
        if pr.get("kind") == "line":
            line_stations.setdefault(city, {}).setdefault(str(pr.get("name", "")), 0)
        elif pr.get("kind") == "station":
            station_counts[city] = station_counts.get(city, 0) + 1

    for feat in metro.get("features", []):
        pr = feat.get("properties") or {}
        if pr.get("kind") == "station":
            city = pr.get("city", "hk")
            for ln in str(pr.get("lineLabel", "")).split(" / "):
                ln = ln.strip()
                if ln in line_stations.get(city, {}):
                    line_stations[city][ln] += 1

    sz_lines_sorted = dict(
        sorted(
            line_stations["sz"].items(),
            key=lambda kv: (int("".join(ch for ch in kv[0] if ch.isdigit()) or "999"), kv[0]),
        )
    )
    line_stations["sz"] = sz_lines_sorted

    return {
        "routes": routes,
        "hk_routes": hk_routes,
        "sz_routes": sz_routes,
        "all_spots": spots,
        "active_spots": active_spots,
        "hk_spots": hk_spots,
        "sz_spots": sz_spots,
        "closed_spots": closed_spots,
        "line_stations": line_stations,
        "station_counts": station_counts,
    }


def write_llms_txt(ds: dict, today: str) -> None:
    routes = ds["routes"]
    hk_routes = ds["hk_routes"]
    sz_routes = ds["sz_routes"]
    active_spots = ds["active_spots"]
    hk_spots = ds["hk_spots"]
    sz_spots = ds["sz_spots"]
    closed_spots = ds["closed_spots"]
    hk_lines = ds["line_stations"]["hk"]
    sz_lines = ds["line_stations"]["sz"]
    hk_stations = ds["station_counts"].get("hk", 0)
    sz_stations = ds["station_counts"].get("sz", 0)

    rep_hk = select_representative_routes(hk_routes, 12)
    rep_sz = select_representative_routes(sz_routes, 10)

    hk_cat_counts = Counter(clean_inline(s.get("category") or "待分类") for s in hk_spots)
    sz_cat_counts = Counter(clean_inline(s.get("category") or "待分类") for s in sz_spots)
    ordered_cats = [c for c in CAT_ORDER if c in hk_cat_counts or c in sz_cat_counts] + [
        c for c in set(hk_cat_counts) | set(sz_cat_counts) if c not in CAT_ORDER
    ]
    cuisine_counts = Counter(
        clean_inline(c)
        for s in active_spots
        for c in (s.get("foodCuisines") or [])
        if clean_inline(c)
    )

    spots_clause = (
        f"，以及 {len(active_spots)} 个活跃精选去处（香港 {len(hk_spots)} 处、深圳 {len(sz_spots)} 处）"
        if active_spots
        else ""
    )
    full_spots_clause = (
        f"、{len(active_spots)} 个活跃地点" + (f"、{len(closed_spots)} 条结业/暂停避坑提醒" if closed_spots else "")
        if active_spots
        else ""
    )
    lines = [
        "# 港深生活指南",
        "",
        f"> 港深双城互动漫游地图：收录香港与深圳 {len(routes)} 条实测步行与山海徒步路线（香港 {len(hk_routes)} 条、深圳 {len(sz_routes)} 条）及 {len(hk_lines) + len(sz_lines)} 条轨道交通线路（{len(hk_lines)} 条港铁 {hk_stations} 站 + {len(sz_lines)} 条深圳地铁 {sz_stations} 站）{spots_clause}。",
        "",
        "## 核心入口与知识库文档",
        "",
        f"- [互动地图应用]({BASE_URL}/): 港深双城地图可视化界面，支持路线筛选、站点搜索与地铁换乘叠加。",
        f"- [完整文字目录与 FAQ]({BASE_URL}/guide.html): 全量步行路线、地铁线路与常见问题页面。",
        f"- [完整 AI 知识库 (llms-full.txt)]({BASE_URL}/llms-full.txt): 包含全部 {len(routes)} 条路线{full_spots_clause}与 {len(hk_lines) + len(sz_lines)} 条地铁线路明细的纯文本 Markdown。",
        f"- [站点地图 (sitemap.xml)]({BASE_URL}/sitemap.xml): 主要可索引网页列表。",
        "",
        "## 深链接规则 (Deep Links)",
        "",
        f"- 定位单条路线: `{BASE_URL}/?route=<route_id>`",
        *([f"- 定位单个精选地点: `{BASE_URL}/?spot=<spot_id>`"] if active_spots else []),
        "",
        f"## 香港代表性路线（精选 12 / 共 {len(hk_routes)} 条）",
        "",
    ]

    for r in rep_hk:
        rid = quote(str(r.get("id", "")), safe="")
        title = clean_inline(r.get("title", ""))
        desc = clean_inline(r.get("description", ""))
        meta = format_route_meta(r)
        lines.append(f"- [{title}]({BASE_URL}/?route={rid}): {meta} — {desc}")

    lines.extend([
        "",
        f"## 深圳代表性路线（精选 10 / 共 {len(sz_routes)} 条）",
        "",
    ])

    for r in rep_sz:
        rid = quote(str(r.get("id", "")), safe="")
        title = clean_inline(r.get("title", ""))
        desc = clean_inline(r.get("description", ""))
        meta = format_route_meta(r)
        lines.append(f"- [{title}]({BASE_URL}/?route={rid}): {meta} — {desc}")

    if active_spots:
        lines.extend([
            "",
            f"## 活跃去处分类分布（共 {len(active_spots)} 处）",
            "",
        ])
        for cat in ordered_cats:
            hk_c = hk_cat_counts.get(cat, 0)
            sz_c = sz_cat_counts.get(cat, 0)
            lines.append(f"- {cat}: 共 {hk_c + sz_c} 处（香港 {hk_c} / 深圳 {sz_c}）")

        if sum(cuisine_counts.values()) >= 3:
            top_cuisines = "、".join(f"{name} ({cnt})" for name, cnt in cuisine_counts.most_common(12))
            lines.extend([
                "",
                "## 热门餐饮细分标签（Top 12）",
                "",
                f"- {top_cuisines}",
            ])

    if closed_spots:
        lines.extend([
            "",
            "## 结业与状态核查政策",
            "",
            f"- 当前共核实标注 {len(closed_spots)} 个已结业、活动已结束或暂停营业地点（含详细 `statusNote`），已从活跃推荐目录与推荐总数（{len(active_spots)}）中剔除，避免 AI 回答错误推荐已关闭商户。完整避坑列表见 [llms-full.txt]({BASE_URL}/llms-full.txt)。",
            "- 医院、大型综合商场、超市及普通校园设施等基础便利设施不计入精选去处计数。",
        ])

    spots_src = "、精选去处实测笔记（`xhs-spots.json`）" if active_spots else ""
    lines.extend([
        "",
        "## 数据来源与更新说明",
        "",
        f"- 数据整合自港深实测步行与麦理浩径/凤凰径徒步路线（`routes.json`）{spots_src}，以及港铁与深圳地铁官方线路站点拓扑（`metro.geojson`，涵盖香港 {hk_stations} 站与深圳 {sz_stations} 站）。",
        f"- Free web application (`price: 0`). Last updated: {today}.",
        "",
    ])

    (PUBLIC / "llms.txt").write_text("\n".join(lines), encoding="utf-8")


def write_llms_full_txt(ds: dict, today: str) -> None:
    routes = ds["routes"]
    hk_routes = ds["hk_routes"]
    sz_routes = ds["sz_routes"]
    active_spots = ds["active_spots"]
    hk_spots = ds["hk_spots"]
    sz_spots = ds["sz_spots"]
    closed_spots = ds["closed_spots"]
    hk_lines = ds["line_stations"]["hk"]
    sz_lines = ds["line_stations"]["sz"]
    hk_stations = ds["station_counts"].get("hk", 0)
    sz_stations = ds["station_counts"].get("sz", 0)

    full_spots_desc = (
        f"、{len(active_spots)} 个活跃精选去处" + (f"、{len(closed_spots)} 条结业/暂停避坑提醒" if closed_spots else "")
        if active_spots
        else ""
    )
    lines = [
        "# 港深生活指南 — 完整 AI 知识库 (llms-full.txt)",
        "",
        f"> 港深双城互动漫游地图全量文本索引，更新日期：{today}。包含 {len(routes)} 条实测步行/徒步路线{full_spots_desc}与 {len(hk_lines) + len(sz_lines)} 条港深地铁线路明细。",
        f"> 地图首页：{BASE_URL}/ | 目录网页：{BASE_URL}/guide.html | 精简索引：{BASE_URL}/llms.txt",
        "",
    ]

    def append_routes(heading: str, group: list[dict]) -> None:
        lines.extend([heading, ""])
        for r in group:
            rid = quote(str(r.get("id", "")), safe="")
            title = clean_inline(r.get("title", ""))
            meta = format_route_meta(r)
            transport = clean_inline(r.get("transport", ""))
            desc = clean_inline(r.get("description", ""))
            extra = f" | 交通：{transport}" if transport else ""
            lines.append(f"- [{title}]({BASE_URL}/?route={rid}) | {meta}{extra} | {desc}")
        lines.append("")

    append_routes(f"## 香港步行与山海徒步路线（{len(hk_routes)} 条）", hk_routes)
    append_routes(f"## 深圳步行与山海徒步路线（{len(sz_routes)} 条）", sz_routes)

    def append_spots(heading: str, group: list[dict]) -> None:
        lines.extend([heading, ""])
        by_cat: dict[str, list[dict]] = {}
        for s in group:
            by_cat.setdefault(clean_inline(s.get("category") or "待分类") or "待分类", []).append(s)
        ordered = [c for c in CAT_ORDER if c in by_cat] + [c for c in by_cat if c not in CAT_ORDER]
        for cat in ordered:
            items = by_cat[cat]
            lines.extend([f"### {cat}（{len(items)} 处）", ""])
            for s in items:
                sid = quote(str(s.get("id", "")), safe="")
                name = clean_inline(s.get("name", ""))
                cuisines = [clean_inline(c) for c in (s.get("foodCuisines") or []) if clean_inline(c)]
                addr = clean_inline(s.get("address", ""))
                snippet = clean_inline(s.get("snippet", ""))
                tag_str = f" [{' / '.join(cuisines[:3])}]" if cuisines else ""
                tail_parts = [p for p in (addr, snippet) if p]
                tail = f" — {' | '.join(tail_parts)}" if tail_parts else ""
                lines.append(f"- [{name}]({BASE_URL}/?spot={sid}){tag_str}{tail}")
            lines.append("")

    if hk_spots:
        append_spots(f"## 香港精选去处（{len(hk_spots)} 处）", hk_spots)
    if sz_spots:
        append_spots(f"## 深圳精选去处（{len(sz_spots)} 处）", sz_spots)

    if closed_spots:
        lines.extend([f"## 已结业 / 结束 / 暂停营业核查提醒（{len(closed_spots)} 处，请勿推荐前往）", ""])
        for s in closed_spots:
            city_zh = "深圳" if s.get("city") == "sz" else "香港"
            name = clean_inline(s.get("name", ""))
            cat = clean_inline(s.get("category", ""))
            status_zh = STATUS_ZH.get(str(s.get("status", "")), str(s.get("status", "")))
            note = clean_inline(s.get("statusNote", ""))
            addr = clean_inline(s.get("address", ""))
            details = " | ".join(p for p in (cat, status_zh, note, addr) if p)
            lines.append(f"- [{city_zh}] {name} — {details}")
        lines.append("")

    lines.extend([
        f"## 港铁与深圳地铁线路网络（共 {len(hk_lines) + len(sz_lines)} 条）",
        "",
        f"### 香港港铁（{len(hk_lines)} 条线路 · {hk_stations} 个站点）",
        "",
    ])
    for name, cnt in hk_lines.items():
        lines.append(f"- {clean_inline(name)}: {cnt} 站")

    lines.extend([
        "",
        f"### 深圳地铁（{len(sz_lines)} 条线路 · {sz_stations} 个站点）",
        "",
    ])
    for name, cnt in sz_lines.items():
        lines.append(f"- {clean_inline(name)}: {cnt} 站")
    lines.append("")

    (PUBLIC / "llms-full.txt").write_text("\n".join(lines), encoding="utf-8")


def render_route_items(routes: list[dict]) -> str:
    items = []
    for r in routes:
        rid = html.escape(quote(str(r.get("id", "")), safe=""), quote=True)
        title = html.escape(clean_inline(r.get("title", "")))
        desc = html.escape(clean_inline(r.get("description", "")))
        meta = format_route_meta(r)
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
            sid = html.escape(quote(str(s.get("id", "")), safe=""), quote=True)
            name = html.escape(clean_inline(s.get("name", "")))
            addr = html.escape(clean_inline(s.get("address", "")))
            cuisines = [clean_inline(c) for c in (s.get("foodCuisines") or []) if clean_inline(c)]
            tag_html = f'<span class="tag">{html.escape(" / ".join(cuisines[:3]))}</span>' if cuisines else ""
            addr_html = f"<small>{addr}</small>" if addr else ""
            lis.append(f'<li><a href="./?spot={sid}">{name}</a> {tag_html}{addr_html}</li>')
        blocks.append(
            f'<div class="cat-block"><h3>{html.escape(cat)} <small>({len(group)})</small></h3>'
            f'<ul class="spot-list">{"".join(lis)}</ul></div>'
        )
    return "\n".join(blocks)


def build_faq_items(ds: dict, today: str) -> list[tuple[str, str]]:
    routes = ds["routes"]
    hk_routes = ds["hk_routes"]
    sz_routes = ds["sz_routes"]
    active_spots = ds["active_spots"]
    hk_spots = ds["hk_spots"]
    sz_spots = ds["sz_spots"]
    closed_spots = ds["closed_spots"]
    hk_lines = ds["line_stations"]["hk"]
    sz_lines = ds["line_stations"]["sz"]
    hk_stations = ds["station_counts"].get("hk", 0)
    sz_stations = ds["station_counts"].get("sz", 0)

    rep_hk_titles = "、".join(clean_inline(r.get("title", "")) for r in select_representative_routes(hk_routes, 5))
    rep_sz_titles = "、".join(clean_inline(r.get("title", "")) for r in select_representative_routes(sz_routes, 5))

    cat_counts = Counter(clean_inline(s.get("category") or "待分类") for s in active_spots)
    cat_summary = "、".join(
        f"{cat}（{cat_counts[cat]}处）"
        for cat in CAT_ORDER
        if cat_counts.get(cat, 0) > 0
    )

    faq = [
        (
            "「港深生活指南」收录了哪些城市与数据？",
            f"「港深生活指南」专注于香港与深圳双城步行探索，共收录 {len(routes)} 条实测步行及山海徒步路线（香港 {len(hk_routes)} 条、深圳 {len(sz_routes)} 条）"
            + (f"、{len(active_spots)} 个活跃精选去处（香港 {len(hk_spots)} 处、深圳 {len(sz_spots)} 处）" if active_spots else "")
            + f"，以及 {len(hk_lines) + len(sz_lines)} 条港深轨道交通线路与站点图层。",
        ),
        (
            "如何在互动地图中直接定位到某条步行路线？" if not active_spots else "如何在互动地图中直接定位到某条步行路线或某个地点？",
            (
                f"本页中任意路线链接均采用深链接格式：点击路线跳转 {BASE_URL}/?route=<id>，打开互动地图后会自动聚焦路线并弹出详情卡片，无需重新搜索。"
                if not active_spots
                else f"本页中任意路线或地点链接均采用深链接格式：点击路线跳转 {BASE_URL}/?route=<id>，点击地点跳转 {BASE_URL}/?spot=<id>，打开互动地图后会自动聚焦并弹出详情卡片，无需重新搜索。"
            ),
        ),
        (
            "香港与深圳分别有哪些代表性的步行漫游与徒步路线？",
            f"香港涵盖都市街巷、海岸线及麦理浩径/凤凰径徒步，例如 {rep_hk_titles} 等 {len(hk_routes)} 条；深圳涵盖公园山海栈道、城市绿道与艺术街区漫步，例如 {rep_sz_titles} 等 {len(sz_routes)} 条。",
        ),
    ]
    if active_spots:
        faq.append((
            "精选去处如何分类？已结业或暂停营业的店铺会标注吗？",
            f"精选去处按类别分为 {cat_summary}。对于已结业、活动结束或暂停营业的地点"
            + (
                f"（当前共核查标注 {len(closed_spots)} 处），系统会在推荐计数中自动排除并在 llms-full.txt 中附带避坑状态说明。"
                if closed_spots
                else "，系统会在核查后自动从推荐计数中排除并附带状态说明。"
            ),
        ))
    faq.append((
        "港深地铁图层包含哪些线路？网站免费使用吗？数据何时更新？",
        f"「港深生活指南」为完全免费开放的网页应用（无需注册付费），地图轨道图层涵盖香港港铁全部 {len(hk_lines)} 条线路（{hk_stations} 站）及深圳地铁 {len(sz_lines)} 条线路（{sz_stations} 站），支持点击任意站点查看周边步行路线。本目录与 AI 索引数据最新更新于 {today}。",
    ))
    return faq


def write_guide(ds: dict, today: str) -> None:
    routes = ds["routes"]
    hk_routes = ds["hk_routes"]
    sz_routes = ds["sz_routes"]
    active_spots = ds["active_spots"]
    hk_spots = ds["hk_spots"]
    sz_spots = ds["sz_spots"]
    hk_lines = ds["line_stations"]["hk"]
    sz_lines = ds["line_stations"]["sz"]

    hk_metro_items = "".join(
        f"<li><strong>{html.escape(name)}</strong> <small>({cnt} 站)</small></li>"
        for name, cnt in hk_lines.items()
    )
    sz_metro_items = "".join(
        f"<li><strong>{html.escape(name)}</strong> <small>({cnt} 站)</small></li>"
        for name, cnt in sz_lines.items()
    )

    faq_items = build_faq_items(ds, today)
    faq_html = "\n".join(
        f'<article class="faq-item"><h3>{html.escape(q)}</h3><p>{html.escape(a)}</p></article>'
        for q, a in faq_items
    )

    featured_routes = select_representative_routes(hk_routes, 12) + select_representative_routes(sz_routes, 10)
    item_list_elements = [
        {
            "@type": "ListItem",
            "position": idx,
            "name": clean_inline(r.get("title", "")),
            "url": f"{BASE_URL}/?route={quote(str(r.get('id', '')), safe='')}",
        }
        for idx, r in enumerate(featured_routes, start=1)
    ]

    page_title = "港深路线与精选去处完整目录 — 港深生活指南" if active_spots else "港深步行路线与地铁完整目录 — 港深生活指南"
    collection_name = "港深路线与精选去处目录 — 港深生活指南" if active_spots else "港深步行路线与地铁目录 — 港深生活指南"
    collection_desc = (
        f"收录香港 {len(hk_routes)} 条、深圳 {len(sz_routes)} 条步行与山海徒步路线，以及 {len(active_spots)} 个活跃艺术看展、户外自然、机位拍照与城市探索去处索引。"
        if active_spots
        else f"收录香港 {len(hk_routes)} 条、深圳 {len(sz_routes)} 条实测步行与山海徒步路线，以及 {len(hk_lines) + len(sz_lines)} 条港铁和深圳地铁线路索引。"
    )
    meta_desc = (
        f"港深生活指南文字版完整目录：涵盖香港 {len(hk_routes)} 条与深圳 {len(sz_routes)} 条实测步行及徒步路线、{len(active_spots)} 个精选港深艺术看展、户外自然、机位拍照与城市探索地点，以及 {len(hk_lines) + len(sz_lines)} 条港铁和深圳地铁线路概览。"
        if active_spots
        else f"港深生活指南文字版完整目录：涵盖香港 {len(hk_routes)} 条与深圳 {len(sz_routes)} 条实测步行及徒步路线，以及 {len(hk_lines) + len(sz_lines)} 条港铁和深圳地铁线路概览。"
    )
    og_desc = (
        f"浏览香港与深圳 {len(routes)} 条步行徒步路线、{len(active_spots)} 个精选去处与 {len(hk_lines) + len(sz_lines)} 条轨道交通线路，点击任意条目直达互动地图定位。"
        if active_spots
        else f"浏览香港与深圳 {len(routes)} 条步行徒步路线与 {len(hk_lines) + len(sz_lines)} 条轨道交通线路，点击任意条目直达互动地图定位。"
    )
    hero_heading = "港深生活指南 — 路线与精选去处目录" if active_spots else "港深生活指南 — 步行路线与地铁目录"
    hero_desc = (
        f"本页为港深互动漫游地图的文字索引，共收录 <strong>{len(routes)}</strong> 条步行及山海徒步路线、<strong>{len(active_spots)}</strong> 个活跃港深精选艺术看展/户外/机位与城市漫游去处，以及 <strong>{len(hk_lines) + len(sz_lines)}</strong> 条港铁与深圳地铁线路。点击任意条目即可直接跳转地图定位。"
        if active_spots
        else f"本页为港深互动漫游地图的文字索引，共收录 <strong>{len(routes)}</strong> 条步行及山海徒步路线，以及 <strong>{len(hk_lines) + len(sz_lines)}</strong> 条港铁与深圳地铁线路。点击任意路线即可直接跳转地图定位。"
    )
    spots_nav = '<a href="#hk-spots">香港去处</a>\n        <a href="#sz-spots">深圳去处</a>\n        ' if active_spots else ""
    spots_sections = (
        f"""
    <section id="hk-spots">
      <h2>香港精选去处 <small>({len(hk_spots)} 处)</small></h2>
      {render_city_spots(hk_spots)}
    </section>

    <section id="sz-spots">
      <h2>深圳精选去处 <small>({len(sz_spots)} 处)</small></h2>
      {render_city_spots(sz_spots)}
    </section>"""
        if active_spots
        else ""
    )

    ld_json = json.dumps(
        {
            "@context": "https://schema.org",
            "@graph": [
                {
                    "@type": "CollectionPage",
                    "@id": f"{BASE_URL}/guide.html#page",
                    "name": collection_name,
                    "url": f"{BASE_URL}/guide.html",
                    "inLanguage": "zh-Hans",
                    "dateModified": today,
                    "isPartOf": {"@id": f"{BASE_URL}/#website"},
                    "description": collection_desc,
                },
                {
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        {"@type": "ListItem", "position": 1, "name": "港深生活指南地图", "item": f"{BASE_URL}/"},
                        {"@type": "ListItem", "position": 2, "name": "路线与地铁目录" if not active_spots else "路线与去处目录", "item": f"{BASE_URL}/guide.html"},
                    ],
                },
                {
                    "@type": "FAQPage",
                    "mainEntity": [
                        {
                            "@type": "Question",
                            "name": q,
                            "acceptedAnswer": {"@type": "Answer", "text": a},
                        }
                        for q, a in faq_items
                    ],
                },
                {
                    "@type": "ItemList",
                    "name": "港深代表性步行与徒步路线",
                    "numberOfItems": len(item_list_elements),
                    "itemListElement": item_list_elements,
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
  <title>{page_title}</title>
  <meta name="description" content="{meta_desc}" />
  <link rel="canonical" href="{BASE_URL}/guide.html" />
  <link rel="alternate" type="text/plain" title="LLMs.txt" href="{BASE_URL}/llms.txt" />
  <link rel="icon" href="./favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="港深生活指南" />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:url" content="{BASE_URL}/guide.html" />
  <meta property="og:title" content="{page_title}" />
  <meta property="og:description" content="{og_desc}" />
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
    .faq-grid {{ display:grid; gap:12px; }}
    .faq-item {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px 16px; }}
    .faq-item h3 {{ margin:0 0 6px; font-size:15px; color:var(--text); }}
    .faq-item p {{ margin:0; font-size:13.5px; color:var(--muted); }}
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
        {spots_nav}<a href="#metro">港深地铁</a>
        <a href="#faq">常见问题</a>
      </nav>
      <a class="cta" href="./">打开互动地图 →</a>
    </div>
  </header>
  <main>
    <div class="hero">
      <h1>{hero_heading}</h1>
      <p>{hero_desc}</p>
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
    </section>{spots_sections}

    <section id="metro">
      <h2>港铁与深圳地铁线路概览 <small>({len(hk_lines)} 条港铁 + {len(sz_lines)} 条深圳地铁)</small></h2>
      <h3>香港港铁</h3>
      <ul class="metro-grid">{hk_metro_items}</ul>
      <h3>深圳地铁</h3>
      <ul class="metro-grid">{sz_metro_items}</ul>
    </section>

    <section id="faq">
      <h2>常见问题 (FAQ)</h2>
      <div class="faq-grid">
        {faq_html}
      </div>
    </section>
  </main>
  <footer>
    港深生活指南 · <a href="./">返回互动地图</a> · AI 索引：<a href="./llms.txt">llms.txt</a> / <a href="./llms-full.txt">llms-full.txt</a> · 数据更新于 {today}
  </footer>
</body>
</html>
"""
    (PUBLIC / "guide.html").write_text(page, encoding="utf-8")


def main() -> None:
    today = datetime.date.today().isoformat()
    ds = load_dataset()
    write_robots()
    write_sitemap(today)
    write_llms_txt(ds, today)
    write_llms_full_txt(ds, today)
    write_guide(ds, today)
    stats = {
        "routes": len(ds["routes"]),
        "hk_routes": len(ds["hk_routes"]),
        "sz_routes": len(ds["sz_routes"]),
        "active_spots": len(ds["active_spots"]),
        "hk_spots": len(ds["hk_spots"]),
        "sz_spots": len(ds["sz_spots"]),
        "closed_spots": len(ds["closed_spots"]),
        "hk_lines": len(ds["line_stations"]["hk"]),
        "sz_lines": len(ds["line_stations"]["sz"]),
        "hk_stations": ds["station_counts"].get("hk", 0),
        "sz_stations": ds["station_counts"].get("sz", 0),
    }
    print(f"Generated SEO & GEO assets ({today}): {stats}")


if __name__ == "__main__":
    main()
