/* ============================================================
   步骤4 生成与优化层
   输入：步骤3 输出的候选原料 + s4_params.js 的浓度/pH/工艺参数
   输出：浓度组合枚举 → 硬约束筛选（pH窗口/配伍/AHA总量/水杨酸限量）
         → 多目标评分 → 稳定性预筛 → 配方草稿 + 完整依据链
   ============================================================ */
(function () {
  'use strict';

  const G = window.S3_GRAPH || { nodes: [], rels: [] };
  const P = window.S4_PARAMS;
  const panel = document.getElementById('s4-panel');
  if (!panel || !P) return;

  const byId = new Map(G.nodes.map(n => [n.id, n]));
  const activeParams = P.actives || {};
  const supportParams = P.supports || {};
  const extras = P.extras || {};
  const weightCases = P.weights || {};
  const weightNames = Object.keys(weightCases);
  const formNames = P.form_names || {};

  let state = null;
  let pool = [];
  let selectedIds = new Set();
  let weightsKey = 'balanced';
  let chosenAlt = 0;
  let lastCalc = null;
  let flash = '';

  // ---------- helpers ----------
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = (v, d) => {
    const k = Math.pow(10, d === undefined ? 1 : d);
    return Math.round(v * k) / k;
  };
  const fmt = (v, d) => (v === null || v === undefined || Number.isNaN(v)) ? '—' : round(v, d === undefined ? 1 : d).toFixed(d === undefined ? 1 : d);

  function nodeName(id) {
    const n = byId.get(id);
    return n ? (n.name || id) : id;
  }
  function outRels(id, rel) {
    return G.rels.filter(r => r.from_id === id && r.relation === rel);
  }
  function hasRel(from, rel, to) {
    return G.rels.some(r => r.from_id === from && r.relation === rel && r.to_id === to);
  }
  function ruleLine(rule) {
    if (!rule) return '';
    const parts = [];
    if (rule.name) parts.push(rule.name);
    if (rule.limit_value !== undefined && rule.limit_value !== null && rule.limit_value !== '') {
      parts.push('限量 ' + rule.limit_value + (rule.unit || ''));
    }
    if (rule.conditions) parts.push(String(rule.conditions));
    return parts.join(' · ');
  }
  function profileLine(p) {
    if (!p) return '';
    const parts = [];
    parts.push('肤质：' + nodeName(p.skin));
    parts.push('痤疮：' + nodeName(p.acne));
    parts.push('严重度：' + nodeName(p.severity));
    parts.push('敏感性：' + nodeName(p.sensitivity));
    parts.push('剂型：' + nodeName(p.form));
    if (p.goals && p.goals.length) parts.push('目标：' + p.goals.map(nodeName).join('、'));
    if (p.populations && p.populations.length) parts.push('限制：' + p.populations.map(nodeName).join('、'));
    return parts.join(' ｜ ');
  }

  // ---------- candidate pool ----------
  function rebuildPool() {
    const arr = (state.availableActives || [])
      .filter(a => a && a.ing && activeParams[a.ing.id])
      .map(a => ({
        id: a.ing.id,
        name: activeParams[a.ing.id].name || a.ing.name,
        status: a.status,
        score: a.score,
        raw: a
      }));
    arr.sort((x, y) => {
      if ((x.status === 'recommended') !== (y.status === 'recommended')) return x.status === 'recommended' ? -1 : 1;
      return y.score - x.score;
    });
    pool = arr;
  }

  function canPair(ids) {
    if (ids.length !== 2) return true;
    const [a, b] = ids;
    const apA = activeParams[a], apB = activeParams[b];
    if (!apA || !apB) return false;
    const lo = Math.max(apA.ph[0], apB.ph[0]);
    const hi = Math.min(apA.ph[1], apB.ph[1]);
    if (lo > hi) return false;
    if (hasRel(a, 'CONFLICTS_WITH', b) || hasRel(b, 'CONFLICTS_WITH', a)) return false;
    // 水杨酸×壬二酸仅在淋洗类同用（RULE/COMPAT-05）；默认选择时避免自动配对成不可用组合。
    if (((a === 'ING-001' && b === 'ING-052') || (a === 'ING-052' && b === 'ING-001')) && state && state.p.form !== 'FORM-03') return false;
    return true;
  }

  function defaultSelection() {
    const recs = pool.filter(c => c.status === 'recommended');
    const cands = recs.length ? recs : pool.slice(0, 1);
    if (recs.length >= 2) {
      for (let i = 0; i < recs.length; i++) {
        for (let j = i + 1; j < recs.length; j++) {
          if (canPair([recs[i].id, recs[j].id])) return new Set([recs[i].id, recs[j].id]);
        }
      }
    }
    return new Set(cands.length ? [cands[0].id] : []);
  }

  // ---------- concentration options ----------
  function concOptions(id, p) {
    const ap = activeParams[id];
    if (!ap) return [];
    let raw = ap.conc;
    if (!Array.isArray(raw)) raw = raw[formClassKey(p)];
    let arr = (Array.isArray(raw) ? raw.slice() : []).map(Number).filter(v => !Number.isNaN(v));
    if (formClassKey(p) === 'leave' && ap.max_leave) arr = arr.filter(v => v <= ap.max_leave + 1e-9);
    if (formClassKey(p) === 'rinse' && ap.max_rinse) arr = arr.filter(v => v <= ap.max_rinse + 1e-9);
    return Array.from(new Set(arr)).sort((a, b) => a - b);
  }
  function formClassKey(p) { return p && p.form === 'FORM-03' ? 'rinse' : 'leave'; }

  // ---------- formula generation ----------
  function activeFlagList(ap) {
    const list = [];
    if (ap.quat) list.push('季铵盐-73：阳离子抑菌剂，改用非离子增稠剂 HEC，避免卡波姆');
    if (ap.zinc) list.push('PCA锌：需去除 EDTA 二钠，避免螯合失活');
    if (ap.oil) list.push('油/精油类活性：需增溶、避光，并提示刺激/致敏可能');
    if (ap.suspend) list.push('壬二酸：需悬浮/高剪切体系，热储与离心验证');
    if (ap.flags && ap.flags.indexOf('photo') >= 0) list.push('水杨酸：光照易变色，需避光包装');
    if (ap.aha) list.push('α-羟基酸：pH≥3.5，总量≤6%（以酸计）；含量≥3% 需标注与防晒同用');
    if (ap.acid_load && !ap.aha) list.push('酸类活性：需低 pH 体系；与烟酰胺同用注意 pH 冲突');
    return list;
  }

  function buildDraft(selComb, p) {
    const list = selComb.map(x => ({ id: x.id, param: activeParams[x.id], cand: pool.find(c => c.id === x.id), conc: x.conc }));
    const anyQuat = list.some(x => x.param.quat);
    const anyZinc = list.some(x => x.param.zinc);
    const anySuspend = list.some(x => x.param.suspend);
    const anyOilActive = list.some(x => x.param.oil);
    const hasAHA = list.some(x => x.param.aha);

    // pH intersection
    const lo = Math.max.apply(null, list.map(x => x.param.ph[0]));
    const hi = Math.min.apply(null, list.map(x => x.param.ph[1]));
    const targetPH = round((lo + hi) / 2, 1);

    const items = [];
    const activeItems = [];
    list.forEach(x => {
      if (x.param.members && x.param.members.length) {
        x.param.members.forEach(m => {
          const pct = round(x.conc * (m.share || 0), 2);
          items.push({
            phase: 'C', name: m.name, pct: pct, pctLabel: fmt(pct, 2) + '%',
            role: (x.param.role || '活性') + '（组分明细）',
            basis: x.param.basis, nodeId: m.id,
            evidence: '组分明细分配：' + (m.share * 100) + '% × ' + x.conc + '% = ' + fmt(pct, 2) + '%'
          });
          activeItems.push({ name: m.name, pct: pct, nodeId: m.id });
        });
      } else {
        items.push({
          phase: 'C', name: x.param.name, pct: x.conc, pctLabel: fmt(x.conc, 2) + '%',
          role: x.param.role, basis: x.param.basis, nodeId: x.id,
          evidence: '候选评估：' + (x.cand && x.cand.status === 'recommended' ? '推荐' : '谨慎可用') + '（' + (x.cand ? x.cand.score : '—') + ' 分）'
        });
        activeItems.push({ name: x.param.name, pct: x.conc, nodeId: x.id });
      }
    });

    const supportAvail = new Set((state.supportAvail || []).map(s => s.ing && s.ing.id).filter(Boolean));
    const includedSupportIds = [];
    let needHEC = false;
    Object.keys(supportParams).forEach(sid => {
      if (!supportAvail.has(sid)) return;
      if (sid === 'ING-045' && (targetPH < 4.5 || anyQuat)) { needHEC = true; return; }
      if (sid === 'ING-046' && anyZinc) return;
      const sp = supportParams[sid];
      items.push({
        phase: sp.phase || 'A', name: sp.name, pct: sp.pct, pctLabel: fmt(sp.pct, 2) + '%',
        role: sp.role, basis: sp.basis, nodeId: sid, evidence: '剂型适配辅助成分（USABLE_IN_FORM）'
      });
      includedSupportIds.push(sid);
    });
    let extraCount = 0;
    if (needHEC) {
      const e = extras.HEC;
      items.push({ phase: e.phase || 'A', name: e.name, pct: e.pct, pctLabel: fmt(e.pct, 2) + '%', role: e.role, basis: e.basis, nodeId: e.id, evidence: '替代卡波姆（非离子增稠）' });
      extraCount++;
    }
    const needSolub = anyOilActive || includedSupportIds.indexOf('ING-061') >= 0 || includedSupportIds.indexOf('ING-062') >= 0;
    if (needSolub && extras.SOLUB) {
      const e = extras.SOLUB;
      items.push({ phase: e.phase || 'C', name: e.name, pct: e.pct, pctLabel: fmt(e.pct, 2) + '%', role: e.role, basis: e.basis, nodeId: e.id, evidence: '增溶精油/脂溶性成分' });
      extraCount++;
    }
    if (anySuspend && extras.SUSP) {
      const e = extras.SUSP;
      items.push({ phase: e.phase || 'C', name: e.name, pct: e.pct, pctLabel: fmt(e.pct, 2) + '%', role: e.role, basis: e.basis, nodeId: e.id, evidence: '壬二酸悬浮体系' });
      extraCount++;
    }
    const pres = extras.PRES;
    const presPct = p.form === 'FORM-03' ? pres.pct_rinse : pres.pct_leave;
    items.push({ phase: pres.phase || 'D', name: pres.name, pct: presPct, pctLabel: fmt(presPct, 2) + '%', role: pres.role, basis: pres.basis, nodeId: pres.id, evidence: '《规范》表4 #37' });
    items.push({ phase: 'E', name: 'pH 调节剂（柠檬酸/氢氧化钠）', pct: null, pctLabel: '适量', role: '调 pH 至目标', basis: '按实测调节；不参与 100% 定量', nodeId: '', evidence: '目标 pH ' + targetPH.toFixed(1) });

    const fixedSum = items.reduce((s, it) => s + (it.pct === null ? 0 : it.pct), 0);
    const waterPct = round(100 - fixedSum, 2);
    const waterItem = { phase: 'A', name: '水', pct: waterPct, pctLabel: fmt(waterPct, 2) + '%', role: '溶剂 / 余量至 100%', basis: '余量计算', nodeId: '', evidence: 'q.s. 至 100%' };
    items.unshift(waterItem);

    // metrics
    const avgScore = list.reduce((s, x) => s + (x.cand ? x.cand.score : 0), 0) / list.length;
    const concFracs = list.map(x => {
      const opts = concOptions(x.id, p);
      if (!opts.length) return 1;
      const mn = Math.min.apply(null, opts.map(Number)), mx = Math.max.apply(null, opts.map(Number));
      return mx > mn ? (x.conc - mn) / (mx - mn) : 1;
    });
    const concFrac = concFracs.reduce((s, v) => s + v, 0) / concFracs.length;

    const includedIds = new Set(list.map(x => x.id));
    let synergyCount = 0;
    list.forEach(x => {
      outRels(x.id, 'SYNERGIZES_WITH').forEach(r => {
        if (includedIds.has(r.to_id) || includedSupportIds.indexOf(r.to_id) >= 0) synergyCount++;
      });
    });
    let efficacy = avgScore * (0.85 + 0.15 * concFrac) + Math.min(8, synergyCount * 2);
    let safety = 100;
    list.forEach(x => {
      const c = x.cand;
      if (!c) return;
      if (c.status === 'caution') safety -= 6;
      const raw = c.raw || {};
      safety -= Math.min(10, ((raw.gaps || []).length) * 1.5);
      safety -= Math.min(10, ((raw.cautions || []).length + (raw.expertCaution || []).length) * 4);
      const opts = concOptions(x.id, p);
      if (opts.length) {
        const mx = Math.max.apply(null, opts.map(Number));
        if (x.conc >= mx - 1e-9) safety -= 8;
        else if (x.conc >= mx * 0.8 - 1e-9) safety -= 4;
      }
    });
    const ahaTotal = list.filter(x => x.param.aha).reduce((s, x) => s + x.conc, 0);
    if (ahaTotal >= 5) safety -= 5;
    if (list.filter(x => x.param.acid_load).length >= 2) safety -= 4;
    if (anyOilActive) safety -= 4;
    if (p.sensitivity === 'SENS-02' && list.some(x => x.param.acid || x.param.aha)) safety -= 3;
    safety = clamp(safety, 35, 100);

    const flags = [];
    if (anySuspend) flags.push({ level: 'warn', text: '壬二酸：需悬浮/高剪切（200目以下、3000–5000 rpm），热储/离心/冻融验证；见 WARN' });
    if (anyOilActive) flags.push({ level: 'warn', text: '含茶树精油等油溶性活性：需增溶并做避光/刺激评估' });
    if (list.some(x => x.param.flags && x.param.flags.indexOf('photo') >= 0)) flags.push({ level: 'info', text: '水杨酸：光照易变色，需避光包装；pH 3.5–4.0' });
    if (ahaTotal > 0) flags.push({ level: ahaTotal >= 3 ? 'warn' : 'info', text: 'α-羟基酸总量 ' + fmt(ahaTotal, 1) + '%：pH≥3.5；' + (ahaTotal >= 3 ? '含量≥3%需标注「与防晒化妆品同时使用」' : '低于3%仍建议防晒提示') });
    if (targetPH < 4.0) flags.push({ level: 'info', text: '低 pH 体系：防腐挑战/增稠需按酸性配方验证（卡波姆已按条件替换为 HEC）' });
    if (anyQuat) flags.push({ level: 'info', text: '季铵盐-73：非离子增稠；避免阴离子/卡波姆；预溶后 40–45℃ 加入' });
    if (anyZinc) flags.push({ level: 'info', text: 'PCA锌：去掉 EDTA 二钠，改用非螯合稳定策略' });
    if (items.some(it => it.name === 'α-红没药醇' || it.name === '神经酰胺 NP')) flags.push({ level: 'info', text: '含油溶性辅助（红没药醇/神经酰胺）：已加 PEG-40 氢化蓖麻油增溶' });
    if (!flags.length) flags.push({ level: 'ok', text: '未发现明显稳定性冲突；仍需小试、稳定性、微生物挑战验证' });

    let stability = 100;
    if (anySuspend) stability -= 10;
    if (anyOilActive) stability -= 8;
    if (ahaTotal >= 3) stability -= 4;
    else if (ahaTotal > 0) stability -= 2;
    if (targetPH < 4.0) stability -= 3;
    if (anyQuat) stability -= 2;
    if (anyZinc) stability -= 2;
    if (needSolub) stability -= 2;
    if (waterPct < 30) stability -= 5;
    stability = clamp(stability, 35, 100);

    const rowCount = items.length;
    let simplicity = 100 - 8 * list.length - 1.2 * (rowCount - 1);
    simplicity = clamp(simplicity, 0, 100);

    const metrics = {
      efficacy: round(clamp(efficacy, 0, 100), 1),
      safety: round(safety, 1),
      stability: round(stability, 1),
      simplicity: round(simplicity, 1)
    };
    const w = weightCases[weightsKey] || weightCases.balanced || { efficacy: 0.45, safety: 0.3, stability: 0.2, simplicity: 0.05 };
    const overall = round(metrics.efficacy * w.efficacy + metrics.safety * w.safety + metrics.stability * w.stability + metrics.simplicity * w.simplicity, 1);

    return {
      activeIds: list.map(x => x.id),
      activeNames: list.map(x => x.param.name),
      activeDetails: list.map(x => ({
        id: x.id, name: x.param.name, conc: x.conc, status: x.cand ? x.cand.status : '—',
        score: x.cand ? x.cand.score : 0, matches: (x.cand && x.cand.raw && x.cand.raw.matches) || [],
        gaps: (x.cand && x.cand.raw && x.cand.raw.gaps) || [],
        cautions: (x.cand && x.cand.raw && x.cand.raw.cautions) || [],
        expertCautions: (x.cand && x.cand.raw && x.cand.raw.expertCaution) || [],
        rules: (x.cand && x.cand.raw && x.cand.raw.rules) || [],
        members: x.param.members || [],
        basis: x.param.basis, flags: activeFlagList(x.param)
      })),
      items, activeItems, pHWindow: [lo, hi], targetPH, waterPct,
      ahaTotal, synergyCount, rowCount,
      metrics, overall, weights: w, weightsKey: weightsKey,
      flags,
      supportIds: includedSupportIds,
      preservative: { name: pres.name, pct: presPct }
    };
  }

  function computeFormulas(ids) {
    const sel = Array.from(ids).filter(id => activeParams[id] && pool.some(c => c.id === id));
    if (!sel.length) return { error: '请先在上方选择至少 1 个候选活性成分。' };
    if (sel.length > 2) return { error: '当前引擎最多同时选择 2 个候选活性成分。' };
    const p = state.p;
    const lo = Math.max.apply(null, sel.map(id => activeParams[id].ph[0]));
    const hi = Math.min.apply(null, sel.map(id => activeParams[id].ph[1]));
    if (lo > hi) return { error: 'pH 窗口无交集：' + sel.map(id => activeParams[id].name + ' ' + activeParams[id].ph[0] + '–' + activeParams[id].ph[1]).join(' / ') + '。建议改选单项或更换组合。', code: 'pH' };
    if (sel.length === 2) {
      const [a, b] = sel;
      if (hasRel(a, 'CONFLICTS_WITH', b) || hasRel(b, 'CONFLICTS_WITH', a)) {
        return { error: '组合命中图谱 CONFLICTS_WITH：' + activeParams[a].name + ' × ' + activeParams[b].name + '。', code: 'conflict' };
      }
      if ((sel.indexOf('ING-001') >= 0 && sel.indexOf('ING-052') >= 0) && p.form !== 'FORM-03') {
        return { error: '水杨酸 × 壬二酸仅在淋洗类同用（规则 COMPAT-05）；当前为 ' + nodeName(p.form) + '。', code: 'compat' };
      }
    }
    const optionLists = sel.map(id => concOptions(id, p));
    if (optionLists.some(o => !o.length)) return { error: '选中原料在当前剂型下没有可用浓度选项。' };

    let combos = [{}];
    sel.forEach((id, idx) => {
      const next = [];
      combos.forEach(c => {
        optionLists[idx].forEach(v => {
          const c2 = Object.assign({}, c);
          c2[id] = v;
          next.push(c2);
        });
      });
      combos = next;
    });

    const results = [];
    let rejected = 0;
    const seen = new Set();
    for (const c of combos) {
      const ahaTotal = sel.filter(id => activeParams[id].aha).reduce((s, id) => s + c[id], 0);
      const key = sel.map(id => id + ':' + c[id]).join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      if (ahaTotal > 6 + 1e-9) { rejected++; continue; }
      const draft = buildDraft(sel.map(id => ({ id: id, conc: c[id] })), p);
      if (draft.waterPct < 20) { rejected++; continue; }
      results.push(draft);
    }
    if (!results.length) return { error: '所有浓度组合都被硬约束淘汰（可能是 AHA 总量>6% 或 水量/剂型约束）。' };
    results.sort((a, b) => b.overall - a.overall);
    // 对全部可行浓度组合计算真实的帕累托前沿（4 个指标的非支配解），
    // 同时把所有可行浓度组合作为备选方案；不再按活性组合强行压成 1 个。
    const pareto = results.filter(a => !results.some(b => b !== a && ['efficacy', 'safety', 'stability', 'simplicity'].every(k => b.metrics[k] >= a.metrics[k]) && ['efficacy', 'safety', 'stability', 'simplicity'].some(k => b.metrics[k] > a.metrics[k])));
    return { results: results.slice(0, 20), allCount: results.length, rejected, paretoCount: pareto.length, comboCount: combos.length };
  }

  // ---------- rendering ----------
  function statusBadge(status) {
    if (status === 'recommended') return '<span class="s4-badge ok">推荐</span>';
    if (status === 'caution') return '<span class="s4-badge warn">谨慎可用</span>';
    return '<span class="s4-badge bad">不可用</span>';
  }
  function metricBar(label, value, color) {
    return '<div class="s4-metric"><div class="s4-metric-head"><span>' + label + '</span><b>' + fmt(value, 1) + '</b></div><div class="s4-bar"><span style="width:' + clamp(value, 0, 100) + '%;background:' + color + '"></span></div></div>';
  }

  function renderPanel() {
    if (!state) { panel.innerHTML = '<div class="s4-empty">页面初始化中…</div>'; return; }
    const p = state.p;
    const profileText = profileLine(p);
    const poolHtml = pool.length
      ? pool.map(c => {
          const checked = selectedIds.has(c.id) ? 'checked' : '';
          return '<label class="s4-chip ' + esc(c.status) + '"><input type="checkbox" data-s4-cand="' + esc(c.id) + '" ' + checked + '><span>' + esc(c.name) + '</span>' + statusBadge(c.status) + '<b>' + c.score + '</b></label>';
        }).join('')
      : '<div class="s4-note">当前档案下没有可用活性候选。</div>';
    const warnSevere = p.severity === 'SEV-03' ? '<div class="alert red"><span class="ico">!</span><div><b>重度痤疮：</b>结节/囊肿/大面积炎症请先到皮肤科就诊；本页配方仅为科研训练辅助推演，不可替代治疗。</div></div>' : '';
    panel.innerHTML =
      '<div class="s4-intro">' +
        '<div class="s4-profile">' + esc(profileText) + '</div>' +
      '</div>' + warnSevere +
      '<section class="s4-box">' +
        '<div class="s4-box-title">① 候选原料（推荐 / 谨慎可用）<span class="s4-hint">最多选 2 个；pH 不交叠时无法生成方案</span></div>' +
        '<div class="s4-chips">' + poolHtml + '</div>' +
        '<div class="s4-controls">' +
          '<label>优化权重：<select id="s4-weights">' + weightNames.map(k => '<option value="' + esc(k) + '" ' + (k === weightsKey ? 'selected' : '') + '>' + esc(weightCases[k].label || k) + '</option>').join('') + '</select></label>' +
          '<span class="s4-picked" id="s4-picked">已选：' + Array.from(selectedIds).map(id => (activeParams[id] || {}).name || id).join(' + ') + '</span>' +
          '<button class="btn primary" id="s4-export" type="button">导出当前配方 JSON</button>' +
        '</div>' +
        '<div class="s4-flash" id="s4-flash">' + esc(flash) + '</div>' +
      '</section>' +
      '<div id="s4-output"></div>';

    panel.querySelectorAll('input[data-s4-cand]').forEach(inp => {
      inp.addEventListener('change', function () {
        const id = inp.getAttribute('data-s4-cand');
        if (inp.checked) {
          if (selectedIds.size >= 2) { inp.checked = false; flash = '当前引擎最多同时选择 2 个活性成分。'; const f = document.getElementById('s4-flash'); if (f) f.textContent = flash; return; }
          selectedIds.add(id);
        } else {
          selectedIds.delete(id);
        }
        flash = '';
        chosenAlt = 0;
        const picked = document.getElementById('s4-picked');
        if (picked) picked.textContent = '已选：' + (Array.from(selectedIds).map(x => (activeParams[x] || {}).name || x).join(' + ') || '无');
        renderOutput();
      });
    });
    const ws = document.getElementById('s4-weights');
    if (ws) ws.addEventListener('change', function () { weightsKey = ws.value; chosenAlt = 0; renderOutput(); });
    const ex = document.getElementById('s4-export');
    if (ex) ex.addEventListener('click', exportCurrent);
    renderOutput();
  }

  function renderOutput() {
    const out = document.getElementById('s4-output');
    if (!out) return;
    const calc = computeFormulas(selectedIds);
    lastCalc = calc;
    if (calc.error) {
      out.innerHTML = '<div class="s4-empty s4-error"><b>无法生成组合：</b>' + esc(calc.error) + '</div>';
      return;
    }
    if (chosenAlt >= calc.results.length) chosenAlt = 0;
    const r = calc.results[chosenAlt];
    const weights = r.weights;
    const isCaution = r.activeDetails.some(a => a.status === 'caution');

    const altHtml = calc.results.length > 1
      ? '<div class="s4-alts"><span>备选方案：</span>' + calc.results.map((x, i) => {
          const altLabel = x.activeDetails.map(d => d.name + ' ' + fmt(d.conc, 1) + '%').join(' + ');
          return '<button class="s4-alt-btn ' + (i === chosenAlt ? 'active' : '') + '" data-s4-alt="' + i + '">' + esc(altLabel) + ' · ' + fmt(x.overall, 1) + '</button>';
        }).join('') + '</div>'
      : '';

    const flagsHtml = r.flags.map(f => '<li class="s4-flag ' + f.level + '"><span>' + (f.level === 'warn' ? '!' : f.level === 'info' ? 'i' : '✓') + '</span>' + esc(f.text) + '</li>').join('');
    const ingRows = r.items.map(it => '<tr><td>' + esc(it.phase) + '</td><td><b>' + esc(it.name) + '</b></td><td>' + esc(it.role) + '</td><td class="num">' + esc(it.pctLabel) + '</td><td class="small">' + esc(it.basis || '') + '</td><td class="small">' + esc(it.evidence || '') + '</td></tr>').join('');

    const evHtml = r.activeDetails.map(a => {
      const matchList = (a.matches || []).map(m => '<li><b>' + esc(m.label || '匹配') + '</b>：' + esc(nodeName(m.targetId)) + ' <span class="s4-muted">(' + esc((m.rel && m.rel.relation) || '') + ')</span></li>').join('');
      const gapList = (a.gaps || []).map(g => '<li>' + esc(g.label || '缺口') + '：' + esc(g.text || '') + (g.note ? ' <span class="s4-muted">' + esc(g.note) + '</span>' : '') + '</li>').join('');
      const cautionList = (a.cautions || []).map(c => '<li>' + esc(c.label || '慎用') + '：' + esc(c.note || '') + '</li>').join('');
      const ruleList = (a.rules || []).map(rule => '<li>' + esc(ruleLine(rule)) + '</li>').join('');
      const members = (a.members && a.members.length) ? '<p class="s4-mini">组分明细：' + a.members.map(m => esc(m.name) + '（' + Math.round(m.share * 100) + '%）').join('、') + '</p>' : '';
      const refs = outRels(a.id, 'EVIDENCED_BY').map(rel => byId.get(rel.to_id)).filter(n => n && n.type === 'Reference');
      const refHtml = refs.length ? '<p class="s4-mini">证据来源：' + refs.map(n => esc(n.name || '')).join('、') + '</p>' : '';
      return '<details class="s4-evidence" open><summary><b>' + esc(a.name) + '</b> · 添加 ' + esc(a.conc) + '%' + (a.status === 'caution' ? ' · <span class="s4-warn-text">谨慎可用</span>' : '') + '</summary>' +
        '<div class="s4-ev-grid">' +
          '<div><h5>匹配依据</h5><ul>' + (matchList || '<li>—</li>') + '</ul>' + (gapList ? '<h5>证据缺口</h5><ul>' + gapList + '</ul>' : '') + (cautionList ? '<h5>慎用 / 警示</h5><ul>' + cautionList + '</ul>' : '') + '</div>' +
          '<div><h5>法规 / 限量模板</h5><ul>' + (ruleList || '<li>无直接限量模板（按普通原料管理）</li>') + '</ul>' + members + refHtml + '<p class="s4-mini">浓度依据：' + esc(a.basis) + '</p><p class="s4-mini">' + a.flags.map(esc).join('<br>') + '</p></div>' +
        '</div></details>';
    }).join('');

    out.innerHTML =
      '<div class="s4-stat-row">' +
        '<div class="s4-stat"><b>' + calc.allCount + '</b><span>可行浓度组合</span></div>' +
        '<div class="s4-stat"><b>' + calc.rejected + '</b><span>硬约束淘汰</span></div>' +
        '<div class="s4-stat"><b>' + calc.paretoCount + '</b><span>帕累托前沿方案</span></div>' +
        '<div class="s4-stat"><b>' + r.rowCount + '</b><span>草稿原料行数</span></div>' +
      '</div>' +
      altHtml +
      '<div class="s4-hero">' +
        '<div class="s4-kicker">' + (chosenAlt === 0 ? '最佳配方草稿' : '备选配方草稿') + (isCaution ? ' · 含谨慎候选' : '') + '</div>' +
        '<h3>' + esc(r.activeNames.join(' + ')) + ' · ' + esc(nodeName(state.p.form)) + '</h3>' +
        '<div class="s4-hero-meta"><span>目标 pH ' + r.targetPH.toFixed(1) + '（窗口 ' + r.pHWindow[0].toFixed(1) + '–' + r.pHWindow[1].toFixed(1) + '）</span><span>水 ' + fmt(r.waterPct, 2) + '%</span><span>AHA总量 ' + fmt(r.ahaTotal, 1) + '%</span><span>协同边 ' + r.synergyCount + '</span></div>' +
        '<div class="s4-score"><b>' + fmt(r.overall, 1) + '</b><span>综合优化分 / 100</span></div>' +
      '</div>' +
      '<section class="s4-box">' +
        '<div class="s4-box-title">多目标评分 <span class="s4-hint">' + esc(weights.label || '') + '：功效 ' + Math.round(weights.efficacy * 100) + '% · 安全 ' + Math.round(weights.safety * 100) + '% · 稳定 ' + Math.round(weights.stability * 100) + '% · 简约 ' + Math.round(weights.simplicity * 100) + '%</span></div>' +
        '<div class="s4-metrics">' +
          metricBar('功效匹配', r.metrics.efficacy, '#2f7d65') +
          metricBar('安全性', r.metrics.safety, '#c05a33') +
          metricBar('稳定性预筛', r.metrics.stability, '#2a6fa8') +
          metricBar('配方简约度', r.metrics.simplicity, '#8a6d3b') +
        '</div>' +
      '</section>' +
      '<section class="s4-box">' +
        '<div class="s4-box-title">② 配方草稿 <span class="s4-hint">百分比合计 100.00%；"适量"不参与定量</span></div>' +
        '<table class="s4-table"><thead><tr><th>相</th><th>成分 / 原料</th><th>作用</th><th class="num">添加量</th><th>依据</th><th>图谱 / 证据</th></tr></thead><tbody>' + ingRows + '</tbody></table>' +
        '<p class="s4-mini">相：A 水相 / 溶剂 · C 活性/增溶/悬浮 · D 防腐 · E pH 调节（阶段编号为工艺投料参考）。水“余量至 100%”。</p>' +
      '</section>' +
      '<section class="s4-box">' +
        '<div class="s4-box-title">③ 稳定性预筛与工艺警告</div>' +
        '<ul class="s4-flags">' + flagsHtml + '</ul>' +
        '<p class="s4-mini">预筛只抓常见冲突（pH、AHA 总量、悬浮/增溶、阳离子/螯合）；未做加速稳定性、光照、包材相容性和微生物挑战，必须实测。</p>' +
      '</section>' +
      '<section class="s4-box">' +
        '<div class="s4-box-title">④ 依据链（匹配依据 → 规则/限量 → 证据来源）</div>' +
        evHtml +
      '</section>' +
      '<div class="s4-disclaimer">本页为配方生成与优化的科研训练推演：浓度窗口、pH、辅料用量和工艺为常用参考/参数化假设。除《化妆品安全技术规范》限量外，均需以实际原料 COA/SDS、小试、稳定性、防腐挑战和法规复核为准；不可替代皮肤科诊疗。</div>';

    out.querySelectorAll('[data-s4-alt]').forEach(b => b.addEventListener('click', function () {
      chosenAlt = Number(b.getAttribute('data-s4-alt')) || 0;
      renderOutput();
    }));
  }

  function exportCurrent() {
    if (!lastCalc || lastCalc.error) {
      const f = document.getElementById('s4-flash');
      if (f) f.textContent = '当前没有可导出的配方，请先解决错误提示。';
      return;
    }
    const r = lastCalc.results[Math.min(chosenAlt, lastCalc.results.length - 1)];
    const data = {
      schema: 's4_formula_draft_v1',
      generated_at: new Date().toISOString(),
      profile: state.p,
      profile_labels: Object.fromEntries(['skin', 'acne', 'severity', 'sensitivity', 'form'].map(k => [k, nodeName(state.p[k])])),
      weights_key: r.weightsKey, weights: r.weights,
      formula: r,
      constraints: {
        ph_window: r.pHWindow, target_ph: r.targetPH,
        aha_total_pct: r.ahaTotal, water_pct: r.waterPct,
        rejected_combinations: lastCalc.rejected,
        all_feasible_combinations: lastCalc.allCount
      },
      disclaimer: '科研训练推演，未经小试/稳定性/微生物挑战/法规复核；不替代医生诊疗。'
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 's4_formula_draft.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    const f = document.getElementById('s4-flash');
    if (f) f.textContent = '已下载 s4_formula_draft.json';
  }

  // ---------- lifecycle ----------
  function updateFromState() {
    state = window.__S4_STATE;
    if (!state) return;
    rebuildPool();
    selectedIds = defaultSelection();
    chosenAlt = 0;
    if (weightNames.indexOf(weightsKey) < 0) weightsKey = weightNames[0] || 'balanced';
    flash = '';
    renderPanel();
  }

  window.S4_UPDATE = updateFromState;
  window.S4_API = {
    compute: computeFormulas,
    currentState: function () { return window.__S4_STATE || null; },
    defaultSelection: defaultSelection,
    getPool: function () { return pool.slice(); },
    getLastCalc: function () { return lastCalc; },
    getChosenAlt: function () { return chosenAlt; },
    getCurrentResult: function () {
      if (!lastCalc || lastCalc.error || !lastCalc.results || !lastCalc.results.length) return null;
      return lastCalc.results[Math.min(chosenAlt, lastCalc.results.length - 1)] || null;
    }
  };
  if (window.__S4_STATE) updateFromState();
})();
