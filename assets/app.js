/* 沪深300ETF穿透率看板 —— 纯前端渲染，无外部依赖 */
(function () {
  'use strict';

  var root = document.getElementById('cards');
  if (!window.DASHBOARD_DATA || !window.DASHBOARD_DATA.days || !window.DASHBOARD_DATA.days.length) {
    root.innerHTML = '<div class="alert">数据文件未能加载，请通过网页服务访问本页，或稍后刷新。</div>';
    return;
  }

  var D, days, latest, prev, focusCodes, meta, TARGET;
  function loadData(src) {
    D = src;
    days = D.days.slice().sort(function (a, b) { return a.date.localeCompare(b.date); });
    latest = days[days.length - 1];
    prev = days.length > 1 ? days[days.length - 2] : null;
    focusCodes = D.focus_codes || [];
    meta = D.meta || {};
    TARGET = meta.target_days || 30;
  }
  loadData(window.DASHBOARD_DATA);

  var C = { blue: '#2563eb', amber: '#e8930c', purple: '#7c5cd6', teal: '#0e9aa7' };
  var FOCUS_COLORS = [C.blue, C.amber, C.purple, C.teal];

  /* ---------- 工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n, d) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    var p = Number(n).toFixed(d === undefined ? 2 : d).split('.');
    p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return p.join('.');
  }
  function delta(v, p) {
    if (p === null || p === undefined || v === null || v === undefined || isNaN(v) || isNaN(p)) {
      return { cls: 'flat', arrow: '', text: '暂无对比数据' };
    }
    var d = v - p;
    if (Math.abs(d) < 1e-9) return { cls: 'flat', arrow: '', text: '与前一交易日持平' };
    return {
      cls: d > 0 ? 'up' : 'down',
      arrow: d > 0 ? '▲' : '▼',
      text: (d > 0 ? '+' : '') + num(d, 4) + ' 个百分点'
    };
  }
  function deltaLine(v, p) {
    var x = delta(v, p);
    return '<div class="card-delta ' + x.cls + '">' +
      (x.arrow ? '<span class="arrow">' + x.arrow + '</span>' : '') + esc(x.text) + '</div>';
  }
  function etfOf(day, code) {
    if (!day || !day.etfs) return null;
    for (var i = 0; i < day.etfs.length; i++) if (day.etfs[i].code === code) return day.etfs[i];
    return null;
  }
  function shortDate(s) { return s ? s.slice(5) : '—'; }

  /* ---------- 顶部 ---------- */
  function renderHeader() {
    var complete = latest.data_status === 'complete';
    var denomLabel = latest.denominator_status === 'official_api'
      ? '中证官方接口值' : '官网核实值';
    document.getElementById('heroMeta').innerHTML =
      '<span class="chip">数据日期 <b>' + esc(latest.date) + '</b></span>' +
      '<span class="chip ' + (complete ? 'ok' : 'warn') + '"><i class="dot ' +
        (complete ? '' : 'warn') + '"></i><b>' +
        (complete ? '数据完整 ' + latest.etf_count + '/' + latest.etf_expected : '数据不完整') +
        '</b></span>' +
      '<span class="chip">分母：<b>' + denomLabel + '</b></span>' +
      '<span class="chip">更新于 ' + esc(D.updated_at || '—') + '</span>';

    var have = days.length;
    var pct = Math.min(100, have / TARGET * 100);
    document.getElementById('progressWrap').innerHTML =
      '<div class="progress-head"><span>官方历史数据积累</span>' +
      '<span><strong>' + have + ' / ' + TARGET + '</strong> 个有效交易日</span></div>' +
      '<div class="progress-track"><div class="progress-fill" style="width:' + pct.toFixed(2) + '%"></div></div>' +
      '<div class="progress-tip">按确认的严格口径，仅使用中证官方实际披露的指数自由流通市值，' +
      '不做历史估算回填；每个交易日收盘后自动增加 1 个真实数据点。全部历史永久保留，' +
      '趋势图可切换近30日、近90日、近一年或全部历史。</div>';
  }

  /* ---------- 状态提示 ---------- */
  function renderAlert() {
    var html = '';
    if (days.length < TARGET) {
      html += '<div class="alert info"><span class="alert-ico">◷</span><div>' +
        '<b>官方历史积累中（' + days.length + '/' + TARGET + '）。</b>' +
        '中证指数官网只公开最新单日的指数自由流通市值，未提供完整历史序列。' +
        '本看板因此不回填估算值，当前先展示已核实的 ' + days.length +
        ' 个官方实际数据点，此后每个交易日自动累积。' +
        '</div></div>';
    }
    var today = new Date();
    var ymd = today.getFullYear() + '-' +
      String(today.getMonth() + 1).padStart(2, '0') + '-' +
      String(today.getDate()).padStart(2, '0');
    var wd = today.getDay();
    if (latest.date < ymd && wd >= 1 && wd <= 5) {
      html += '<div class="alert"><span class="alert-ico">◔</span><div>' +
        '<b>今日数据尚未更新。</b>最新数据日期为 ' + esc(latest.date) +
        '；定时任务在交易日收盘、数据源发布完毕后运行，当日数据就绪前不会用旧值冒充。' +
        '</div></div>';
    }
    if (latest.data_status !== 'complete') {
      html += '<div class="alert"><span class="alert-ico">⚠</span><div>' +
        '<b>当日数据不完整（' + latest.etf_count + '/' + latest.etf_expected + '）。</b>' +
        '缺失项未按零计算，结果为暂估值，请谨慎使用。</div></div>';
    }
    document.getElementById('alertBar').innerHTML = html;
  }

  /* ---------- 指标卡 ---------- */
  function renderCards() {
    var dAll = delta(latest.total_ratio_pct, prev && prev.total_ratio_pct);
    var dFocus = delta(latest.focus_ratio_pct, prev && prev.focus_ratio_pct);
    var dShare = delta(latest.focus_share_pct, prev && prev.focus_share_pct);
    var cntDelta = prev ? latest.etf_count - prev.etf_count : null;

    function card(idx, label, value, unit, dl, foot) {
      return '<div class="card c' + idx + '">' +
        '<div class="card-label">' + label + '</div>' +
        '<div class="card-value">' + value + '<span class="unit">' + unit + '</span></div>' +
        dl + '<div class="card-foot">' + foot + '</div></div>';
    }
    var cntLine = cntDelta === null
      ? '<div class="card-delta flat">首个数据日</div>'
      : (cntDelta === 0
          ? '<div class="card-delta flat">与前一交易日持平</div>'
          : '<div class="card-delta ' + (cntDelta > 0 ? 'up' : 'down') + '">' +
            (cntDelta > 0 ? '+' : '') + cntDelta + ' 只（名单变更）</div>');

    document.getElementById('cards').innerHTML =
      card(1, '全部ETF合计穿透率', num(latest.total_ratio_pct, 4), '%',
        deltaLine(latest.total_ratio_pct, prev && prev.total_ratio_pct),
        '合计场内市值 <b>' + num(latest.total_mktcap_yi) + ' 亿元</b> · 含 ' + latest.etf_count + ' 只') +
      card(2, '四只重点ETF合计穿透率', num(latest.focus_ratio_pct, 4), '%',
        deltaLine(latest.focus_ratio_pct, prev && prev.focus_ratio_pct),
        '合计场内市值 <b>' + num(latest.focus_mktcap_yi) + ' 亿元</b> · 为全部ETF的子集') +
      card(3, '四只重点ETF规模占比', num(latest.focus_share_pct, 2), '%',
        deltaLine(latest.focus_share_pct, prev && prev.focus_share_pct),
        '衡量四只产品对全部ETF的代表性') +
      card(4, '纳入统计ETF数量', String(latest.etf_count), '只',
        cntLine,
        '分母 <b>' + num(latest.denominator_yi) + ' 亿元</b> · 数据状态 ' +
        (latest.data_status === 'complete' ? '完整' : '不完整'));

    void dAll; void dFocus; void dShare;
  }

  /* ---------- 趋势图 ---------- */
  var currentView = 'total';
  var currentRange = '30';
  var RANGE_LABELS = {
    '30': '近30个交易日',
    '90': '近90个交易日',
    '250': '近一年（约250个交易日）',
    'all': '全部历史'
  };

  function chartDays() {
    if (currentRange === 'all') return days.slice();
    var count = Number(currentRange);
    return days.slice(Math.max(0, days.length - count));
  }

  function updateRangeButtons() {
    var seg = document.getElementById('rangeSwitch');
    Array.prototype.forEach.call(seg.querySelectorAll('button[data-range]'), function (b) {
      var active = b.getAttribute('data-range') === currentRange;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function seriesFor(view) {
    if (view === 'total') {
      return [
        { name: '全部ETF合计', color: C.blue, get: function (d) { return d.total_ratio_pct; } },
        { name: '四只重点ETF合计', color: C.amber, get: function (d) { return d.focus_ratio_pct; } }
      ];
    }
    return focusCodes.map(function (code, i) {
      var e = etfOf(latest, code);
      return {
        name: e ? e.name : code,
        color: FOCUS_COLORS[i % FOCUS_COLORS.length],
        get: function (d) { var x = etfOf(d, code); return x ? x.ratio_pct : null; }
      };
    });
  }

  function renderChart() {
    var visibleDays = chartDays();
    document.getElementById('chartTitle').textContent = RANGE_LABELS[currentRange] + '趋势';
    updateRangeButtons();
    var wrap = document.getElementById('chartWrap');
    var W = Math.max(300, wrap.clientWidth || 320);
    var narrow = W < 560;
    var H = narrow ? 230 : 290;
    var padL = narrow ? 44 : 52, padR = narrow ? 12 : 18, padT = 14, padB = 30;
    var svg = document.getElementById('chart');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('height', String(H));

    var series = seriesFor(currentView);
    var vals = [];
    visibleDays.forEach(function (d) {
      series.forEach(function (s) { var v = s.get(d); if (v !== null && !isNaN(v)) vals.push(v); });
    });
    if (!vals.length) vals = [0, 1];
    var vmin = Math.min.apply(null, vals), vmax = Math.max.apply(null, vals);
    var span = vmax - vmin;
    if (span < 0.02) { var mid = (vmax + vmin) / 2; vmin = mid - 0.02; vmax = mid + 0.02; span = vmax - vmin; }
    vmin -= span * 0.22; vmax += span * 0.22; span = vmax - vmin;

    var n = visibleDays.length;
    function X(i) { return padL + (W - padL - padR) * (n === 1 ? 0.5 : i / (n - 1)); }
    function Y(v) { return padT + (vmax - v) / span * (H - padT - padB); }

    var out = [];
    // 水平网格与刻度
    var ticks = 4;
    for (var t = 0; t <= ticks; t++) {
      var v = vmax - span * t / ticks;
      var y = Y(v);
      out.push('<line class="grid-line" x1="' + padL + '" y1="' + y.toFixed(1) +
        '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '"/>');
      out.push('<text class="axis-text" x="' + (padL - 7) + '" y="' + (y + 3.5).toFixed(1) +
        '" text-anchor="end">' + v.toFixed(2) + '%</text>');
    }
    out.push('<line class="axis-line" x1="' + padL + '" y1="' + (H - padB) +
      '" x2="' + (W - padR) + '" y2="' + (H - padB) + '"/>');

    // X 轴标签
    var step = Math.max(1, Math.ceil(n / (narrow ? 5 : 9)));
    visibleDays.forEach(function (d, i) {
      if (i % step !== 0 && i !== n - 1) return;
      out.push('<text class="axis-text" x="' + X(i).toFixed(1) + '" y="' + (H - padB + 17) +
        '" text-anchor="middle">' + shortDate(d.date) + '</text>');
    });

    // 折线与点
    series.forEach(function (s, si) {
      var pts = [];
      visibleDays.forEach(function (d, i) {
        var v = s.get(d);
        if (v === null || isNaN(v)) return;
        pts.push({ x: X(i), y: Y(v), i: i, v: v });
      });
      if (!pts.length) return;
      var path = pts.map(function (p, k) {
        return (k === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
      }).join(' ');
      out.push('<path class="series-line" stroke="' + s.color + '" d="' + path + '"/>');
      var dotStep = Math.max(1, Math.ceil(n / 160));
      pts.forEach(function (p) {
        if (p.i % dotStep !== 0 && p.i !== n - 1) return;
        out.push('<circle class="series-dot" data-si="' + si + '" data-i="' + p.i +
          '" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.6" fill="' + s.color + '"/>');
      });
    });
    svg.innerHTML = out.join('');

    // 图例
    document.getElementById('legend').innerHTML = series.map(function (s) {
      return '<span class="legend-item"><i class="legend-swatch" style="background:' + s.color +
        '"></i>' + esc(s.name) + '</span>';
    }).join('');

    document.getElementById('chartNote').textContent =
      RANGE_LABELS[currentRange] + '：显示 ' + n + ' 个官方实际数据点；' +
      '历史共 ' + days.length + ' 个交易日，全部永久保留，不做估算回填。' +
      '点击或触摸数据点可查看当日明细。';

    // tooltip 绑定
    var tip = document.getElementById('tooltip');
    Array.prototype.forEach.call(svg.querySelectorAll('.series-dot'), function (dot) {
      dot.addEventListener('click', function (ev) {
        ev.stopPropagation();
        showTip(tip, visibleDays[Number(dot.getAttribute('data-i'))], series, dot, W);
      });
      dot.addEventListener('touchstart', function (ev) {
        ev.stopPropagation();
        showTip(tip, visibleDays[Number(dot.getAttribute('data-i'))], series, dot, W);
      }, { passive: true });
    });
  }

  function showTip(tip, d, series, dot, W) {
    if (!d) return;
    var rows = series.map(function (s) {
      var v = s.get(d);
      return '<div class="tt-row"><span>' + esc(s.name) + '</span><span>' +
        (v === null || v === undefined ? '—' : num(v, 4) + '%') + '</span></div>';
    }).join('');
    tip.innerHTML = '<div class="tt-date">' + esc(d.date) + '</div>' + rows +
      '<div class="tt-row"><span>指数自由流通市值</span><span>' + num(d.denominator_yi) + '亿</span></div>' +
      (d.index_close ? '<div class="tt-row"><span>沪深300收盘</span><span>' + num(d.index_close) + '</span></div>' : '') +
      '<div class="tt-row"><span>纳入ETF</span><span>' + d.etf_count + '只</span></div>';
    var x = Number(dot.getAttribute('cx'));
    var y = Number(dot.getAttribute('cy'));
    tip.style.left = Math.max(95, Math.min(W - 95, x)) + 'px';
    tip.style.top = Math.max(60, y - 10) + 'px';
    tip.hidden = false;
  }

  /* ---------- 四只重点 ---------- */
  function renderFocus() {
    var html = focusCodes.map(function (code, i) {
      var e = etfOf(latest, code);
      if (!e) return '';
      var pe = etfOf(prev, code);
      var dl = delta(e.ratio_pct, pe && pe.ratio_pct);
      var shareOfFocus = latest.focus_mktcap_yi ? e.mktcap_yi / latest.focus_mktcap_yi * 100 : null;
      return '<div class="focus-card">' +
        '<div class="fc-top"><div><div class="fc-name">' + esc(e.name) + '</div>' +
        '<div class="fc-code">' + esc(code) + ' · ' + esc(e.company || '') + '</div></div>' +
        '<span class="fc-rank">重点 ' + (i + 1) + '</span></div>' +
        '<div class="fc-value">' + num(e.ratio_pct, 4) + '<span class="unit">%</span></div>' +
        '<div class="card-delta ' + dl.cls + '">' +
          (dl.arrow ? '<span class="arrow">' + dl.arrow + '</span>' : '') + esc(dl.text) + '</div>' +
        '<div class="fc-row"><span>场内市值</span><b>' + num(e.mktcap_yi) + ' 亿元</b></div>' +
        '<div class="fc-row"><span>基金份额</span><b>' + num(e.shares_yi) + ' 亿份</b></div>' +
        '<div class="fc-row"><span>收盘价 / 净值</span><b>' + num(e.close, 3) + ' / ' +
          (e.nav ? num(e.nav, 4) : '—') + '</b></div>' +
        '<div class="fc-row"><span>占四只合计</span><b>' + num(shareOfFocus, 2) + '%</b></div>' +
        '<div class="bar"><div class="bar-fill" style="width:' + Math.min(100, shareOfFocus || 0).toFixed(2) + '%"></div></div>' +
        '</div>';
    }).join('');
    document.getElementById('focusGrid').innerHTML = html ||
      '<div class="alert">未找到指定重点ETF数据。</div>';
  }

  /* ---------- 明细表 ---------- */
  function renderTable() {
    var list = latest.etfs.slice().sort(function (a, b) { return b.mktcap_yi - a.mktcap_yi; });
    var heads = ['代码', '简称', '基金公司', '份额(亿份)', '收盘价', '单位净值', '场内市值(亿元)', '穿透率', '单日变化', '状态'];
    var body = list.map(function (e) {
      var pe = etfOf(prev, e.code);
      var dl = delta(e.ratio_pct, pe && pe.ratio_pct);
      var isFocus = focusCodes.indexOf(e.code) >= 0;
      var cells = [
        ['<span class="code-cell">' + esc(e.code) + '</span>', '代码'],
        ['<span class="name-cell">' + esc(e.name) + (isFocus ? '<span class="tag-focus">重点</span>' : '') + '</span>', '简称'],
        [esc(e.company || '—'), '基金公司'],
        [num(e.shares_yi), '份额(亿份)'],
        [num(e.close, 3), '收盘价'],
        [e.nav ? num(e.nav, 4) : '<span class="na">—</span>', '单位净值'],
        ['<b>' + num(e.mktcap_yi) + '</b>', '场内市值(亿元)'],
        ['<b>' + num(e.ratio_pct, 4) + '%</b>', '穿透率'],
        ['<span class="' + dl.cls + '">' + (dl.arrow ? dl.arrow + ' ' : '') + esc(dl.text) + '</span>', '单日变化'],
        ['<span class="' + (latest.data_status === 'complete' ? 'down' : 'up') + '">' +
          (latest.data_status === 'complete' ? '完整' : '暂估') + '</span>', '状态']
      ];
      return '<tr>' + cells.map(function (c) {
        return '<td data-label="' + esc(c[1]) + '">' + c[0] + '</td>';
      }).join('') + '</tr>';
    }).join('');

    var sumCells = [
      ['<b>合计</b>', '代码'],
      [latest.etf_count + ' 只', '简称'],
      ['—', '基金公司'], ['—', '份额(亿份)'], ['—', '收盘价'], ['—', '单位净值'],
      ['<b>' + num(latest.total_mktcap_yi) + '</b>', '场内市值(亿元)'],
      ['<b>' + num(latest.total_ratio_pct, 4) + '%</b>', '穿透率'],
      ['<span class="' + delta(latest.total_ratio_pct, prev && prev.total_ratio_pct).cls + '">' +
        delta(latest.total_ratio_pct, prev && prev.total_ratio_pct).text + '</span>', '单日变化'],
      [latest.data_status === 'complete' ? '完整' : '暂估', '状态']
    ];
    var sumRow = '<tr class="tbl-sum">' + sumCells.map(function (c) {
      return '<td data-label="' + esc(c[1]) + '">' + c[0] + '</td>';
    }).join('') + '</tr>';

    document.getElementById('tableWrap').innerHTML =
      '<table><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + body + sumRow + '</tbody></table>';

    document.getElementById('tableSub').textContent =
      '数据日期 ' + latest.date + ' · 共 ' + latest.etf_count + ' 只 · 按场内市值降序 · 单日变化单位为百分点（红升绿降）';
  }

  /* ---------- 口径与来源 ---------- */
  function renderAbout() {
    var sources = (meta.sources || []).map(function (s) {
      return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a></li>';
    }).join('');
    document.getElementById('about').innerHTML =
      '<h2>计算口径、数据来源与说明</h2>' +
      '<div class="about-grid">' +
        '<div class="about-box"><h3>指标定义</h3>' +
          '<p><b>穿透率</b> = ' + esc(meta.formula || '纳入ETF规模 ÷ 指数自由流通市值 × 100%') + '</p>' +
          '<p style="margin-top:6px"><b>ETF规模</b>：' + esc(meta.size_basis || '') + '</p>' +
          '<p style="margin-top:6px"><b>分母</b>：' + esc(meta.denominator_desc || '') + '</p>' +
          '<p style="margin-top:6px"><b>单日变化</b>：当日穿透率 − 前一交易日穿透率，单位为<b>百分点</b>；' +
          '按中国市场习惯，上升显示红色，下降显示绿色。</p>' +
          '<p style="margin-top:6px;color:#a8560a">' + esc(meta.caveat || '') + '</p>' +
        '</div>' +
        '<div class="about-box"><h3>统计范围与数据原则</h3>' +
          '<p>' + esc(meta.scope_rule || '') + '</p>' +
          '<p style="margin-top:6px">' + esc(meta.focus_note || '') + '</p>' +
          '<p style="margin-top:6px"><b>四只指定重点ETF</b>：' +
            focusCodes.map(function (c) { var e = etfOf(latest, c); return esc(c) + (e ? ' ' + esc(e.company) : ''); }).join('、') + '</p>' +
          '<p style="margin-top:6px"><b>严格规则</b>：分子与分母必须为同一交易日；缺失不按零处理；' +
          '不使用估算值、不以旧数据冒充当日数据；每日保存原始数据、名单、计算结果与来源。' +
          '全部历史永久保留、不按条数裁剪，趋势图可切换时间范围。</p>' +
          '<p style="margin-top:6px"><b>数据来源</b></p><ul>' + sources + '</ul>' +
        '</div>' +
      '</div>' +
      '<details><summary>自动更新与免费部署说明（展开查看）</summary>' +
        '<div class="detail-body">' +
          '<p>本看板是<strong>纯静态网页</strong>，日常使用无需保持个人电脑开机。' +
          '网页只负责展示，数据由云端定时任务每日写入 <code>data/history.json</code> 与 <code>assets/data.js</code>。</p>' +
          '<ol>' +
            '<li>把本项目全部文件放入一个<strong>公开 GitHub 仓库</strong>（免费）。</li>' +
            '<li>在仓库 Settings → Pages 选择从 <code>main</code> 分支根目录部署，即可获得手机、电脑都能打开的网址。</li>' +
            '<li>仓库已内置 <code>.github/workflows/daily.yml</code>：北京时间每个工作日 18:30 自动运行、20:30 补跑，也可手动触发。</li>' +
            '<li>定时任务执行 <code>scripts/update_data.py</code>：获取当日ETF行情与中证官方自由流通市值 → ' +
              '校验日期一致性与完整性 → 计算三个层次穿透率 → 追加保存历史并自动提交。</li>' +
            '<li>网页自动读取最新结果；数据未就绪或口径不一致时拒绝写入，页面显示"尚未更新"或"数据不完整"。</li>' +
          '</ol>' +
          '<p><strong>免费说明：</strong>公开仓库的 GitHub Pages 与 GitHub Actions 均属免费额度，' +
          '无需购买服务器、数据库或域名。需接受的限制：平台免费政策可能调整；定时在收盘后运行，不提供实时行情；' +
          '仓库连续 60 天无任何活动时计划任务可能被暂停，重新启用即可；境外网络偶有接口不可达时脚本会跳过该次更新并保留上次结果。</p>' +
          '<p><strong>当前口径说明：</strong>首版分子统一采用腾讯公开行情接口的「最新份额 × 当日收盘价」场内市值，' +
          '所有历史数据点均按同一口径复算，不使用第三方不同口径的数值拼接。' +
          '基金净值口径（份额 × 单位净值）待历史净值数据源验证完整后另行并列展示，不与场内市值口径混用。</p>' +
        '</div>' +
      '</details>';
  }

  /* ---------- 交互 ---------- */
  function bind() {
    var seg = document.getElementById('chartSwitch');
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]');
      if (!b) return;
      currentView = b.getAttribute('data-view');
      Array.prototype.forEach.call(seg.querySelectorAll('button'), function (x) {
        x.classList.toggle('active', x === b);
      });
      document.getElementById('tooltip').hidden = true;
      renderChart();
    });

    var rangeSeg = document.getElementById('rangeSwitch');
    rangeSeg.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-range]');
      if (!b) return;
      currentRange = b.getAttribute('data-range');
      document.getElementById('tooltip').hidden = true;
      renderChart();
    });

    document.addEventListener('click', function () {
      document.getElementById('tooltip').hidden = true;
    });

    var toggle = document.getElementById('viewToggle');
    var wrap = document.getElementById('tableWrap');
    function setCardMode(on) {
      wrap.classList.toggle('card-view', on);
      toggle.textContent = on ? '切换表格视图' : '切换卡片视图';
    }
    setCardMode(window.innerWidth < 640);
    toggle.addEventListener('click', function () { setCardMode(!wrap.classList.contains('card-view')); });

    var timer = null;
    window.addEventListener('resize', function () {
      clearTimeout(timer);
      timer = setTimeout(renderChart, 160);
    });
  }

  function renderAll() {
    renderHeader();
    renderAlert();
    renderCards();
    renderChart();
    renderFocus();
    renderTable();
    renderAbout();
  }
  renderAll();
  bind();

  // 在线访问时强制读取最新历史文件，避免浏览器缓存 data.js 导致看到旧数据。
  // file:// 本地打开时跳过（fetch 不可用），继续使用内嵌的 data.js。
  if (location.protocol !== 'file:' && typeof fetch === 'function') {
    fetch('data/history.json?_=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && d.days && d.days.length && d.updated_at && d.updated_at !== D.updated_at) {
          loadData(d);
          renderAll();
        }
      })
      .catch(function () { /* 网络异常时保留已渲染的数据 */ });
  }
})();
