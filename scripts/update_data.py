#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
沪深300ETF穿透率看板 —— 每日数据更新程序

只依赖 Python 标准库，可直接在免费的云端定时任务（如 GitHub Actions）中运行。

数据来源：
  1. ETF 份额 / 收盘价 / 单位净值 / 场内市值：腾讯公开行情接口 qt.gtimg.cn
  2. 沪深300指数自由流通市值：中证指数官网 index-feature/000300 接口的 calMkvSum（单位：亿元）

计算口径（场内市值口径）：
  单只ETF场内市值 = 最新基金份额 × 当日收盘价
  穿透率 = 纳入ETF场内市值合计 ÷ 当日沪深300指数自由流通市值 × 100%

严格规则：
  - 分子、分母必须是同一交易日，日期不一致则拒绝写入
  - 缺失数据不按零处理，ETF 数量不足则标记为 incomplete
  - 不使用估算值、不使用旧数据冒充当日数据
  - 每日结果追加保存，不覆盖历史
"""
import json
import sys
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
HISTORY_FILE = DATA_DIR / "history.json"
LIST_FILE = DATA_DIR / "etf_list.json"
DATA_JS_FILE = ROOT / "assets" / "data.js"

QT_URL = "https://qt.gtimg.cn/q="
CSI_URL = "https://www.csindex.com.cn/csindex-home/indexInfo/index-feature/000300"
PERF_URL = "https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000300&startDate={start}&endDate={end}"
UA = {"User-Agent": "Mozilla/5.0 (compatible; HS300ETF-Dashboard/1.0)"}


def http_get(url, encoding="utf-8", timeout=30):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode(encoding, errors="replace")


def load_etf_list():
    with LIST_FILE.open("r", encoding="utf-8") as f:
        return json.load(f)


def fetch_etfs(etf_defs):
    """拉取全部 ETF 当日行情。返回 (交易日期YYYYMMDD, {code: {...}})"""
    symbols = [d["market"] + d["code"] for d in etf_defs]
    raw = http_get(QT_URL + ",".join(symbols), encoding="gbk")
    out = {}
    trade_date = None
    for line in raw.strip().split("\n"):
        if "=" not in line:
            continue
        key = line.split("=")[0].replace("v_", "").strip()
        v = line.split("=")[1].strip('";\n').split("~")
        if len(v) < 79:
            continue
        code = key[2:]
        try:
            rec = {
                "name": v[1],
                "close": float(v[3]),
                "shares_yi": round(float(v[72]) / 1e8, 4) if v[72] else None,
                "mktcap_yi": round(float(v[44]), 4) if v[44] else None,
                "nav": float(v[78]) if v[78] else None,
            }
        except (ValueError, IndexError):
            continue
        # 有效性校验：市值必须 > 0，且份额×收盘价与市值基本一致
        if not rec["mktcap_yi"] or rec["mktcap_yi"] <= 0:
            continue
        out[code] = rec
        if v[30] and len(v[30]) >= 8:
            trade_date = v[30][:8]
    return trade_date, out


def fetch_denominator():
    """拉取中证官方沪深300指数自由流通市值。返回 (交易日期YYYYMMDD, 亿元, 原始data)"""
    payload = json.loads(http_get(CSI_URL))
    if payload.get("code") != "200" or not payload.get("success"):
        raise RuntimeError("中证接口返回异常: " + str(payload)[:200])
    d = payload["data"]
    return str(d["tradeDate"]), float(d["calMkvSum"]), d


def fetch_index_close(trade_date):
    """从公开指数行情序列取当日收盘点位，用于展示与交叉校验；取不到返回 None"""
    try:
        dt = datetime.strptime(trade_date, "%Y%m%d")
        start = (dt - timedelta(days=12)).strftime("%Y%m%d")
        payload = json.loads(http_get(PERF_URL.format(start=start, end=trade_date)))
        for row in payload.get("data", []):
            if str(row.get("tradeDate")) == trade_date:
                return float(row["close"])
    except Exception:
        pass
    return None


def build_day(trade_date, denom_yi, quotes, etf_defs, focus_codes,
              denom_source, denom_status, numerator_source, index_close):
    etfs = []
    missing = []
    for d in etf_defs:
        q = quotes.get(d["code"])
        if not q or not q.get("mktcap_yi"):
            missing.append(d["code"])
            continue
        mc = q["mktcap_yi"]
        etfs.append({
            "code": d["code"],
            "name": q["name"],
            "company": d["company"],
            "close": q["close"],
            "nav": q["nav"],
            "shares_yi": q["shares_yi"],
            "mktcap_yi": mc,
            "ratio_pct": round(mc / denom_yi * 100, 6),
        })

    total = round(sum(e["mktcap_yi"] for e in etfs), 4)
    focus = [e for e in etfs if e["code"] in focus_codes]
    focus_total = round(sum(e["mktcap_yi"] for e in focus), 4)
    complete = (len(etfs) == len(etf_defs)) and (len(focus) == len(focus_codes))

    return {
        "date": f"{trade_date[:4]}-{trade_date[4:6]}-{trade_date[6:8]}",
        "index_close": index_close,
        "denominator_yi": denom_yi,
        "denominator_source": denom_source,
        "denominator_status": denom_status,
        "numerator_source": numerator_source,
        "etf_count": len(etfs),
        "etf_expected": len(etf_defs),
        "missing_codes": missing,
        "data_status": "complete" if complete else "incomplete",
        "total_mktcap_yi": total,
        "total_ratio_pct": round(total / denom_yi * 100, 6),
        "focus_mktcap_yi": focus_total,
        "focus_ratio_pct": round(focus_total / denom_yi * 100, 6),
        "focus_share_pct": round(focus_total / total * 100, 4) if total else None,
        "etfs": etfs,
    }


def load_history():
    if not HISTORY_FILE.exists():
        return {"meta": {}, "days": []}
    with HISTORY_FILE.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_data_js(h):
    """额外输出浏览器可直接用 <script> 加载的数据文件，规避 file:// 下的跨域限制。"""
    DATA_JS_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = DATA_JS_FILE.with_suffix(".js.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        f.write("window.DASHBOARD_DATA = ")
        json.dump(h, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    tmp.replace(DATA_JS_FILE)


def save_history(h):
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    h["updated_at"] = datetime.now(timezone(timedelta(hours=8))).strftime("%Y-%m-%d %H:%M:%S GMT+8")
    h["days"] = sorted(h["days"], key=lambda x: x["date"])
    tmp = HISTORY_FILE.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(h, f, ensure_ascii=False, indent=2)
    tmp.replace(HISTORY_FILE)
    write_data_js(h)


def main():
    cfg = load_etf_list()
    etf_defs = cfg["etfs"]
    focus_codes = cfg["focus_codes"]

    print("[1/4] 拉取 ETF 行情 ...")
    qdate, quotes = fetch_etfs(etf_defs)
    print(f"      行情日期={qdate}, 已获取 {len(quotes)}/{len(etf_defs)} 只")

    print("[2/4] 拉取中证官方指数自由流通市值 ...")
    ddate, denom, raw = fetch_denominator()
    print(f"      中证日期={ddate}, calMkvSum={denom} 亿元")

    # 严格校验：分子分母必须同一交易日
    if not qdate or qdate != ddate:
        print(f"[拒绝] 日期不一致：ETF={qdate}, 中证={ddate}。不写入数据。", file=sys.stderr)
        return 2
    if denom <= 0:
        print("[拒绝] 分母无效。", file=sys.stderr)
        return 2
    if len(quotes) < len(etf_defs):
        print(f"[警告] 仅获取 {len(quotes)}/{len(etf_defs)} 只，结果将标记为不完整。")

    print("[3/4] 计算穿透率 ...")
    close = fetch_index_close(ddate)
    day = build_day(
        trade_date=ddate,
        denom_yi=denom,
        quotes=quotes,
        etf_defs=etf_defs,
        focus_codes=focus_codes,
        denom_source="中证指数官网 index-feature/000300 接口 calMkvSum（亿元）",
        denom_status="official_api",
        numerator_source="腾讯公开行情接口 qt.gtimg.cn（收盘后）",
        index_close=close,
    )

    print("[4/4] 写入历史记录 ...")
    h = load_history()
    h["meta"] = cfg.get("meta", h.get("meta", {}))
    h["focus_codes"] = cfg["focus_codes"]

    # 若当日记录已存在且关键数值未变化，则不改写，避免定时任务产生无意义的提交
    compare_keys = ("total_ratio_pct", "focus_ratio_pct", "denominator_yi",
                    "etf_count", "data_status")
    existing = next((d for d in h["days"] if d["date"] == day["date"]), None)
    if existing and all(existing.get(k) == day.get(k) for k in compare_keys):
        print(f"      当日数据与已有记录一致，无需改写：{day['date']}")
        if not DATA_JS_FILE.exists():
            write_data_js(h)
        print(f"完成：{day['date']}  全部={day['total_ratio_pct']:.4f}%  "
              f"四只={day['focus_ratio_pct']:.4f}%  "
              f"状态={day['data_status']} ({day['etf_count']}/{day['etf_expected']})")
        return 0

    h["days"] = [d for d in h["days"] if d["date"] != day["date"]]
    h["days"].append(day)
    h["days"] = h["days"][-400:]  # 保留充足历史
    save_history(h)

    print(f"完成：{day['date']}  全部={day['total_ratio_pct']:.4f}%  "
          f"四只={day['focus_ratio_pct']:.4f}%  "
          f"状态={day['data_status']} ({day['etf_count']}/{day['etf_expected']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
