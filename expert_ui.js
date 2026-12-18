/* 专家系统前端：本地规则解释 + 未推荐原因 + DeepSeek AI 专家面板 */
(function () {
  'use strict';

  var G = window.S3_GRAPH || { nodes: [], rels: [] };
  var byId = new Map(G.nodes.map(function (n) { return [n.id, n]; }));
  var LS_KEY = 's5_deepseek_api_key';
  var memoryKey = '';
  var lastContext = '';
  var lastSignature = '__init__';
  var asking = false;

  var API_URL = 'https://api.deepseek.com/chat/completions';
  var MODEL = 'deepseek-chat';
  var SYSTEM_PROMPT = [
    '你是「祛痘配方与原料知识图谱」科研演示中的 AI 专家助手。',
    '必须遵守以下规则：',
    '1. 只依据用户消息中【证据】部分提供的皮肤档案、图谱关系、规则、来源和【当前配方草稿】回答；不要使用证据之外的知识，不要编造。',
    '2. 每个关键结论后标注证据编号，如 [REL-xxxx]、[RULE-xxx]、[REF-xxx]、[ING-xxx]；没有证据时明确写“证据不足”。',
    '3. 不得进行疾病诊断或开处方；遇到重度痤疮、3岁以下儿童、孕期/哺乳期、高度敏感/屏障受损要提示就医或咨询专业人士。',
    '4. 回答简洁，使用分点结构：结论 → 依据 → 限制/风险。'
  ].join('\n');

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nodeName(id) {
    var n = byId.get(id);
    return n ? (n.name || id) : (id || '—');
  }
  function propText(r) {
    if (!r || !r.props) return '';
    return String(r.props).split(/[;；]/).map(function (s) { return s.trim(); }).filter(Boolean).join('；');
  }
  function relLine(r) {
    return '[' + r.id + '] ' + nodeName(r.from_id) + ' —' + r.relation + '→ ' + nodeName(r.to_id) +
      (propText(r) ? ' · ' + propText(r) : '') + (r.source ? ' · source=' + r.source : '');
  }
  function relEvidenceText(r) {
    return relLine(r);
  }
  function currentFormulaDraft() {
    try {
      if (window.S4_API && typeof window.S4_API.getCurrentResult === 'function') {
        return window.S4_API.getCurrentResult();
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function statusLabel(status) {
    return status === 'recommended' ? '推荐' :
      status === 'caution' ? '谨慎可用' :
        status === 'forbidden' ? '禁忌 / 禁用' :
          status === 'not_recommended' ? '不推荐' : (status || '未评估');
  }
  function levelClass(level) {
    return level === 'danger' ? 'critical' : (level === 'warn' ? 'warn' : 'info');
  }
  function levelLabel(level) {
    return level === 'danger' ? '安全红线' : (level === 'warn' ? '谨慎提示' : '建议 / 解释');
  }
  function getStoredKey() {
    try { return localStorage.getItem(LS_KEY) || memoryKey || ''; } catch (e) { return memoryKey || ''; }
  }
  function setStoredKey(v) {
    memoryKey = v || '';
    try {
      if (memoryKey) localStorage.setItem(LS_KEY, memoryKey);
      else localStorage.removeItem(LS_KEY);
    } catch (e) { /* 浏览器禁用 localStorage 时只用内存 */ }
  }
  function selectedIdsFromDom() {
    try {
      return Array.prototype.slice.call(
        document.querySelectorAll('#s4-panel input[data-s4-cand]:checked')
      ).map(function (inp) { return inp.getAttribute('data-s4-cand'); }).filter(Boolean);
    } catch (e) { return []; }
  }

  function evidenceItemsHtml(evList) {
    if (!evList || !evList.length) return '';
    return '<ul class="s5-evidence">' + evList.map(function (e) {
      if (e.kind === 'rel') {
        return '<li><span class="evi-id">' + esc(e.id) + '</span>' +
          esc(e.from) + ' <span>—' + esc(e.relation) + '→</span> ' + esc(e.to) +
          (e.props ? ' <span class="evi-note">' + esc(e.props) + '</span>' : '') +
          (e.source ? ' <span class="evi-note">source: ' + esc(e.source) + '</span>' : '') + '</li>';
      }
      return '<li>' + esc(e.text || '') + '</li>';
    }).join('') + '</ul>';
  }

  function ruleCard(f, suppressed) {
    var lv = levelClass(f.level);
    var ev = f.evidence || [];
    var evHtml = ev.length
      ? '<details class="s5-evi-details"><summary>查看依据（' + ev.length + ' 条图谱关系 / 说明）</summary>' + evidenceItemsHtml(ev) + '</details>'
      : '<div class="s5-if">依据：通用规则（无单独图谱边）</div>';
    return '<div class="s5-rule' + (suppressed ? ' suppressed' : '') + '" data-level="' + lv + '">' +
      '<div class="s5-rule-head">' +
        '<span class="s5-chip id">' + esc(f.id) + '</span>' +
        '<span class="s5-chip prio">优先级 ' + esc(f.priority) + '</span>' +
        '<span class="s5-chip conf">置信度 ' + esc(f.confidence) + '</span>' +
        '<span class="s5-chip level-' + lv + '">' + esc(levelLabel(f.level)) + '</span>' +
        '<span class="s5-chip muted">第 ' + esc(f.iteration) + ' 轮</span>' +
        (suppressed ? '<span class="s5-chip suppressed-chip">被 ' + esc(f.suppressedBy || '更高优先级规则') + ' 压制</span>' : '') +
      '</div>' +
      '<div class="s5-rule-name">' + esc(f.name) + '</div>' +
      '<div class="s5-if"><b>IF</b>：' + esc(f.when || '（由前序事实触发）') + '</div>' +
      '<div class="s5-conclusion-text"><b>THEN</b>：' + esc(f.then || f.name) + '</div>' +
      evHtml + '</div>';
  }

  function renderWhy(state, selected) {
    var box = $('s5-why-result');
    var sel = $('s5-why-select');
    if (!box || !sel) return;
    var a = (state.actives || []).filter(function (x) { return x.ing && x.ing.id === sel.value; })[0];
    if (!a) { box.innerHTML = '<span class="s5-muted">没有找到该成分。</span>'; return; }
    var isSel = (selected || []).indexOf(a.ing.id) >= 0;
    var lines = [];
    lines.push('<div class="s5-why-line"><span class="s5-badge ' + esc(a.status) + '">' + esc(statusLabel(a.status)) + '</span>' +
      (isSel ? '<span class="s5-badge selected">已选用</span>' : '') +
      '<b>' + esc(a.ing.name) + '</b> <code>' + esc(a.ing.id) + '</code>' +
      ' <span class="s5-muted">匹配度 ' + esc(a.score) + '/100</span></div>');

    if (a.status === 'forbidden') {
      lines.push('<div class="s5-why-line"><b>结论：</b>当前档案命中禁忌/禁用关系，不能作为本轮推荐或配方活性。</div>');
    } else if (a.status === 'not_recommended') {
      lines.push('<div class="s5-why-line"><b>结论：</b>当前皮肤档案下没有进入推荐范围（图谱适用关系缺失或剂型不匹配）。</div>');
    } else if (a.status === 'caution') {
      lines.push('<div class="s5-why-line"><b>结论：</b>图谱评估为「谨慎可用」：有证据缺口或慎用提示，需要结合实际情况并在专业人士指导下使用。</div>');
    } else if (a.status === 'recommended') {
      lines.push('<div class="s5-why-line"><b>结论：</b>' + (isSel ? '图谱评估为推荐，且已在当前候选组合中选用。' : '图谱评估为推荐，只是本次未勾选；可回到上方候选原料中手动选择（最多 2 个）。') + '</div>');
    }

    function pushList(title, items) {
      if (!items || !items.length) return;
      lines.push('<div class="s5-why-line"><b>' + esc(title) + '</b><ul>' + items.map(function (x) {
        return '<li>' + x + '</li>';
      }).join('') + '</ul></div>');
    }
    if (a.contras && a.contras.length) {
      pushList('禁忌关系（CONTRAINDICATED_FOR）', a.contras.map(function (c) {
        return esc(c.target || '') + (c.note ? '：' + esc(c.note) : '') + (c.rel ? ' <code>' + esc(c.rel.id) + ' · ' + esc(c.rel.relation) + '</code>' : '');
      }));
    }
    if (a.expertContra && a.expertContra.length) pushList('专家规则（禁忌）', a.expertContra.map(esc));
    if (a.cautions && a.cautions.length) {
      pushList('慎用关系（CAUTION_FOR）', a.cautions.map(function (c) {
        return esc(c.label || '慎用') + (c.note ? '：' + esc(c.note) : '') + (c.rel ? ' <code>' + esc(c.rel.id) + '</code>' : '');
      }));
    }
    if (a.expertCaution && a.expertCaution.length) pushList('专家规则（慎用）', a.expertCaution.map(esc));
    if (a.gaps && a.gaps.length) pushList('证据缺口', a.gaps.map(function (g) {
      return esc(g.label || '缺口') + '：' + esc(g.text || '') + (g.note ? '（' + esc(g.note) + '）' : '');
    }));
    if (a.matches && a.matches.length) {
      pushList('正向匹配关系', a.matches.map(function (m) {
        var r = m.rel;
        return esc(m.label || '') + '：' + esc(nodeName(m.targetId)) + (r ? ' <code>' + esc(r.id) + ' · ' + esc(r.relation) + '</code>' : '');
      }));
    }
    if (a.rules && a.rules.length) {
      pushList('法规/限量约束', a.rules.map(function (r) {
        return '[' + esc(r.id) + '] ' + esc(r.name) + (r.conditions ? '：' + esc(r.conditions) : '') + (r.source ? '（' + esc(r.source) + '）' : '');
      }));
    }
    if (a.status === 'not_recommended' && (!a.contras || !a.contras.length) && (!a.gaps || !a.gaps.length) &&
      (!a.cautions || !a.cautions.length) && (!a.expertContra || !a.expertContra.length)) {
      lines.push('<div class="s5-why-line"><span class="s5-muted">图谱没有为该成分建立与当前皮肤档案/痤疮类型匹配的正向关系，因此不推荐。</span></div>');
    }
    box.innerHTML = lines.join('');
  }

  function renderLocal(state, selected, result) {
    var root = $('expert-local');
    if (!root) return;
    if (!state) { root.innerHTML = '<div class="s5-placeholder">等待皮肤档案…</div>'; return; }
    if (!result) { root.innerHTML = '<div class="s5-placeholder">专家推理失败。</div>'; return; }
    var eff = (result.effective || []).slice().sort(function (a, b) {
      return (b.priority - a.priority) || (b.confidence - a.confidence);
    });
    var sup = result.suppressed || [];
    var fired = result.fired || [];
    var danger = eff.filter(function (f) { return f.level === 'danger'; });
    var warn = eff.filter(function (f) { return f.level === 'warn'; });
    var overall = danger.length
      ? '存在安全红线/高风险信号：优先遵循红线指示，必要时就医或咨询专业人士。'
      : (warn.length ? '有需要谨慎的项：先做局部试用、控制浓度与使用范围。' : '未命中安全红线或主要警示，可按当前候选配方继续评估。');
    var conclusionText = eff.length
      ? eff.slice(0, 4).map(function (f) { return f.name; }).join('；')
      : '未命中专家规则；请检查皮肤档案是否已完整填写。';
    var stats = '<div class="s5-stat-row">' +
      '<span class="s5-stat">命中 ' + fired.length + ' 条规则</span>' +
      '<span class="s5-stat">有效 ' + eff.length + '</span>' +
      '<span class="s5-stat muted">被消解 ' + sup.length + '</span>' +
      '<span class="s5-stat muted">推理 ' + (result.iterations || 0) + ' 轮</span>' +
      '<span class="s5-stat ' + (danger.length ? 'warn' : '') + '">安全红线 ' + danger.length + '</span>' +
      '</div>';
    var cards = eff.length
      ? eff.map(function (f) { return ruleCard(f, false); }).join('')
      : '<div class="s5-muted">没有命中规则。</div>';
    var supCards = sup.length
      ? '<details class="s5-context-box"><summary>被冲突消解压制的规则（' + sup.length + ' 条）</summary>' +
        sup.map(function (f) { return ruleCard(f, true); }).join('') + '</details>'
      : '';
    var rulesIds = eff.map(function (f) { return f.id; }).join(',');
    var actives = state.actives || [];
    var opts = actives.map(function (a) {
      var nm = a.ing.name + '（' + statusLabel(a.status) + ' ' + a.score + '）';
      return '<option value="' + esc(a.ing.id) + '">' + esc(nm) + '</option>';
    }).join('');
    var defaultWhy = '';
    var candidates = actives.filter(function (a) { return selected.indexOf(a.ing.id) < 0; });
    if (candidates.length) {
      var badFirst = candidates.filter(function (a) { return a.status === 'not_recommended' || a.status === 'forbidden'; })[0];
      defaultWhy = (badFirst || candidates[0]).ing.id;
    } else if (actives.length) defaultWhy = actives[0].ing.id;

    root.innerHTML =
      '<div class="s5-local-head"><h3>本地规则推理（无需 API Key）</h3>' + stats + '</div>' +
      '<div class="s5-block">' +
        '<div class="s5-conclusion-grid">' +
          '<div class="s5-conclusion ' + (danger.length ? 'bad' : warn.length ? 'caution' : 'rec') + '"><b>综合判断</b><span>' + esc(overall) + '</span></div>' +
          '<div class="s5-conclusion"><b>规则命中</b><span>' + fired.length + ' 条；有效 ' + eff.length + ' 条；被压制 ' + sup.length + ' 条；推理 ' + (result.iterations || 0) + ' 轮</span></div>' +
          '<div class="s5-conclusion"><b>主要结论</b><span>' + esc(conclusionText) + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="s5-block">' +
        '<div class="s5-block-title">命中的专家规则（' + eff.length + ' 条有效，按优先级排序）</div>' + cards + supCards +
      '</div>' +
      '<div class="s5-why-box">' +
        '<h3>为什么没推荐某个成分？</h3>' +
        '<div class="s5-why-row"><label>选择一个活性成分：<select id="s5-why-select">' + opts + '</select></label></div>' +
        '<div id="s5-why-result" class="s5-why-result"></div>' +
      '</div>';

    var whySel = $('s5-why-select');
    if (whySel && defaultWhy) {
      whySel.value = defaultWhy;
      whySel.addEventListener('change', function () { renderWhy(state, selected); });
    }
    renderWhy(state, selected);
  }

  function buildContext(state, selected, result) {
    var p = state.p || {};
    var lines = [];
    function pn(id) { return nodeName(id); }
    lines.push('【皮肤档案】');
    lines.push('- 肤质：' + pn(p.skin));
    lines.push('- 痤疮类型：' + pn(p.acne));
    lines.push('- 严重程度：' + pn(p.severity));
    lines.push('- 敏感性：' + pn(p.sensitivity));
    lines.push('- 限制人群：' + ((p.populations && p.populations.length) ? p.populations.map(pn).join('、') : '无'));
    lines.push('- 当前已在用：' + ((p.current && p.current.length) ? p.current.join('、') : '无'));
    lines.push('- 正在使用/计划使用的剂型：' + pn(p.form));
    lines.push('- 目标：' + ((p.goals && p.goals.length) ? p.goals.map(pn).join('、') : '未选择'));

    lines.push('');
    lines.push('【候选活性（图谱匹配结果；status 与匹配度来自规则参考）】');
    (state.actives || []).forEach(function (a) {
      lines.push('- ' + a.ing.name + ' [' + a.ing.id + ']：状态=' + statusLabel(a.status) + '，匹配度=' + a.score +
        (a.status === 'forbidden' ? '（禁忌，不得使用）' : ''));
      if (a.contras && a.contras.length) lines.push('  禁忌：' + a.contras.map(function (c) {
        return (c.target || '') + (c.note ? '（' + c.note + '）' : '') + (c.rel ? ' [' + c.rel.id + ']' : '');
      }).join('；'));
      if (a.expertContra && a.expertContra.length) lines.push('  专家禁忌：' + a.expertContra.join('；'));
      if (a.cautions && a.cautions.length) lines.push('  慎用：' + a.cautions.map(function (c) {
        return (c.label || '') + (c.note ? '：' + c.note : '') + (c.rel ? ' [' + c.rel.id + ']' : '');
      }).join('；'));
      if (a.expertCaution && a.expertCaution.length) lines.push('  专家慎用：' + a.expertCaution.join('；'));
      if (a.gaps && a.gaps.length) lines.push('  证据缺口：' + a.gaps.map(function (g) {
        return (g.label || '') + '：' + (g.text || '');
      }).join('；'));
      if (a.matches && a.matches.length) lines.push('  正向匹配：' + a.matches.map(function (m) {
        return (m.label || '') + '→' + nodeName(m.targetId) + (m.rel ? ' [' + m.rel.id + ']' : '');
      }).join('；'));
    });

    var selectedActives = (state.actives || []).filter(function (a) { return selected.indexOf(a.ing.id) >= 0; });
    lines.push('');
    lines.push('【当前选用的活性成分（候选）】');
    if (!selectedActives.length) lines.push('- 无。请让用户在上方候选原料中勾选。');
    selectedActives.forEach(function (a) {
      lines.push('● ' + a.ing.name + ' [' + a.ing.id + ']：状态=' + statusLabel(a.status) + '，匹配度=' + a.score);
      if (a.rules && a.rules.length) {
        lines.push('  法规限量/使用条件：');
        a.rules.forEach(function (r) {
          lines.push('  - [' + r.id + '] ' + r.name + '；限量=' + (r.limit_value || '—') + (r.unit || '') +
            '；条件=' + (r.conditions || '—') + '；来源=' + (r.source || '—'));
        });
      }
      var rels = [];
      if (a.matches) a.matches.forEach(function (m) { if (m.rel) rels.push(m.rel); });
      if (a.cautions) a.cautions.forEach(function (c) { if (c.rel) rels.push(c.rel); });
      if (a.contras) a.contras.forEach(function (c) { if (c.rel) rels.push(c.rel); });
      if (rels.length) {
        var seen = {};
        lines.push('  与皮肤档案直接相关的图谱关系：');
        rels.forEach(function (r) {
          if (seen[r.id]) return; seen[r.id] = true;
          lines.push('  - ' + relLine(r));
        });
      }
      var evRels = G.rels.filter(function (r) { return r.from_id === a.ing.id && r.relation === 'EVIDENCED_BY'; });
      if (evRels.length) {
        lines.push('  证据来源：');
        evRels.forEach(function (r) {
          var ref = byId.get(r.to_id);
          if (ref) lines.push('  - [' + ref.id + '] ' + (ref.name || '') + '：' + (ref.definition || '') + (ref.url ? ' ' + ref.url : ''));
        });
      }
    });

    lines.push('');
    lines.push('【当前配方草稿（配方草稿与优化结果，必须与实际页面显示一致）】');
    var draft = currentFormulaDraft();
    if (!draft) {
      lines.push('- 当前没有可用的配方草稿（可能未选择活性、浓度/pH 不交叠、组合冲突，或正在等待页面重新计算）。');
    } else {
      var calc = (window.S4_API && typeof window.S4_API.getLastCalc === 'function') ? window.S4_API.getLastCalc() : null;
      var altIndex = (window.S4_API && typeof window.S4_API.getChosenAlt === 'function') ? window.S4_API.getChosenAlt() : 0;
      lines.push('- 当前方案：' + (draft.activeNames || []).join(' + ') + ' · ' + nodeName(p.form) +
        (altIndex > 0 ? '（备选方案 ' + altIndex + '）' : '（最佳方案）'));
      lines.push('- 综合优化分：' + Number(draft.overall).toFixed(1) + ' / 100；目标 pH：' +
        Number(draft.targetPH).toFixed(1) + '（pH 窗口 ' + draft.pHWindow[0].toFixed(1) + '–' + draft.pHWindow[1].toFixed(1) + '）');
      lines.push('- 水：' + Number(draft.waterPct).toFixed(2) + '%；AHA 总量：' + Number(draft.ahaTotal).toFixed(1) + '%；协同边：' + (draft.synergyCount || 0));
      if (draft.weights) {
        lines.push('- 优化权重：' + (draft.weights.label || '') + '（功效 ' + Math.round(draft.weights.efficacy * 100) +
          '%、安全 ' + Math.round(draft.weights.safety * 100) + '%、稳定 ' + Math.round(draft.weights.stability * 100) +
          '%、简约 ' + Math.round(draft.weights.simplicity * 100) + '%）');
      }
      if (draft.metrics) {
        lines.push('- 多目标评分：功效匹配 ' + Number(draft.metrics.efficacy).toFixed(1) +
          '；安全性 ' + Number(draft.metrics.safety).toFixed(1) +
          '；稳定性预筛 ' + Number(draft.metrics.stability).toFixed(1) +
          '；配方简约度 ' + Number(draft.metrics.simplicity).toFixed(1));
      }
      lines.push('- 所选活性浓度：' + (draft.activeDetails || []).map(function (a) {
        return a.name + ' ' + a.conc + '%';
      }).join('；'));
      lines.push('- 配方草稿（水余量至 100%；"适量"不参与定量）：');
      (draft.items || []).forEach(function (it) {
        lines.push('  - [' + it.phase + '] ' + it.name + ' | 作用=' + it.role + ' | 添加量=' + it.pctLabel +
          (it.basis ? ' | 依据=' + it.basis : '') + (it.evidence ? ' | 图谱/证据=' + it.evidence : ''));
      });
      if (draft.flags && draft.flags.length) {
        lines.push('- 稳定性预筛与工艺警告：');
        draft.flags.forEach(function (f) {
          lines.push('  - [' + f.level + '] ' + f.text);
        });
      }
      if (calc) {
        lines.push('- 组合与备选：可行浓度组合 ' + calc.allCount + ' 个；硬约束淘汰 ' + calc.rejected +
          ' 个；当前为第 ' + (altIndex + 1) + ' / ' + ((calc.results && calc.results.length) || 1) + ' 个可选方案。');
      }
    }

    lines.push('');
    lines.push('【图谱配伍规则（Compatibility 节点与适用对象）】');
    G.nodes.filter(function (n) { return n.type === 'Compatibility'; }).forEach(function (n) {
      var applies = G.rels.filter(function (r) {
        return r.relation === 'APPLIES_TO' && (r.from_id === n.id || r.to_id === n.id);
      }).map(function (r) {
        return (r.from_id === n.id ? r.to_id : r.from_id);
      }).map(nodeName);
      var pairKey = String(n.name || '').split('·')[0].split('×').map(function (s) { return s.trim(); })
        .filter(Boolean).sort().join('|');
      var pairTriggered = (state.compatChecked || []).some(function (c) {
        return c.both && c.info && c.info.pair &&
          c.info.pair.slice().sort().join('|') === pairKey;
      });
      lines.push('- [' + n.id + '] ' + (n.name || '') + '：' + (n.definition || '') +
        (applies.length ? '；适用=' + applies.join('、') : '') +
        (n.source ? '；来源=' + n.source : ''));
      if (pairTriggered) lines.push('  ** 本次候选组合命中此配伍规则（条目同时出现在本轮候选中）');
    });

    lines.push('');
    lines.push('【图谱参考来源 Reference】');
    G.nodes.filter(function (n) { return n.type === 'Reference'; }).forEach(function (n) {
      lines.push('- [' + n.id + '] ' + (n.name || '') + '：' + (n.definition || '') + (n.url ? ' ' + n.url : ''));
    });

    lines.push('');
    lines.push('【专家规则推理结果（本地前向链式推理 + 冲突消解）】');
    lines.push('命中 ' + (result.fired || []).length + ' 条；有效 ' + (result.effective || []).length +
      ' 条；被压制 ' + (result.suppressed || []).length + ' 条；推理轮次 ' + (result.iterations || 0));
    (result.fired || []).forEach(function (f) {
      lines.push('- [' + f.id + '] ' + f.name + '（优先级 ' + f.priority + '，置信度 ' + f.confidence +
        (f.suppressed ? '，被 ' + (f.suppressedBy || '高优先级规则') + ' 压制，不生效' : '') + '）；THEN：' + f.then);
      (f.evidence || []).forEach(function (e) {
        lines.push('  依据：' + (e.kind === 'rel' ? relEvidenceText(e) : (e.text || '')));
      });
    });

    return lines.join('\n');
  }

  function setAiStatus(msg, isError) {
    var el = $('s5-ai-status');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isError ? 'var(--red)' : '';
  }
  function setAnswerHtml(html) {
    var el = $('s5-ai-answer');
    if (el) el.innerHTML = html;
  }
  function answerPlaceholder() {
    setAnswerHtml('<div class="s5-muted">点击「AI 专家分析」后在此显示回答；无 Key 时请先看上方本地规则解释。</div>');
  }
  function refreshContext(state, selected, result) {
    var ctx = buildContext(state, selected, result);
    lastContext = ctx;
    var pre = $('s5-ai-context');
    if (pre) pre.textContent = SYSTEM_PROMPT + '\n\n' + ctx;
    var draft = currentFormulaDraft();
    var sig = JSON.stringify(state.p) + '|' + selected.join(',') + '|' +
      (draft ? [draft.activeNames.join('+'), draft.targetPH, draft.overall, draft.waterPct, draft.ahaTotal].join('|') : 'no-draft') +
      '|' + ((window.S4_API && typeof window.S4_API.getChosenAlt === 'function') ? window.S4_API.getChosenAlt() : 0);
    if (lastSignature !== '__init__' && lastSignature !== sig) {
      answerPlaceholder();
    }
    lastSignature = sig;
  }
  function updateKeyState() {
    var key = getStoredKey();
    var input = $('s5-api-key');
    if (input && !input.value) input.value = key;
    var stateEl = $('s5-key-state');
    if (stateEl) stateEl.textContent = key ? 'Key 已保存在本浏览器' : '未保存 Key（只能使用本地规则）';
  }

  function renderExpert() {
    var state = window.__S4_STATE;
    var root = $('expert-local');
    if (!state || !root) return;
    if (!window.EXPERT_ENGINE || !window.EXPERT_RULES) {
      root.innerHTML = '<div class="s5-placeholder">专家模块加载失败：缺少 expert_engine.js / expert_rules.js。</div>';
      return;
    }
    var selected = selectedIdsFromDom();
    var result;
    try { result = window.EXPERT_ENGINE.run(state, selected); } catch (e) {
      root.innerHTML = '<div class="s5-placeholder">专家推理出错：' + esc(e.message || e) + '</div>';
      return;
    }
    renderLocal(state, selected, result);
    refreshContext(state, selected, result);
  }

  var renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    setTimeout(function () { renderQueued = false; renderExpert(); }, 0);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        ta.remove();
        if (ok) resolve(); else reject(new Error('浏览器不支持自动复制'));
      } catch (e) { reject(e); }
    });
  }

  async function askAI() {
    if (asking) return;
    var key = getStoredKey().trim();
    if (!key) {
      setAiStatus('请先输入并保存 DeepSeek API Key；上方本地规则推理无需 Key，可继续使用。', true);
      return;
    }
    var state = window.__S4_STATE;
    if (!state) { setAiStatus('尚未生成皮肤档案/配方结果，请稍候。', true); return; }
    var selected = selectedIdsFromDom();
    var result;
    try { result = window.EXPERT_ENGINE.run(state, selected); } catch (e) {
      setAiStatus('本地规则推理失败：' + (e.message || e), true); return;
    }
    var ctx = buildContext(state, selected, result);
    lastContext = ctx;
    var pre = $('s5-ai-context');
    if (pre) pre.textContent = SYSTEM_PROMPT + '\n\n' + ctx;
    var qEl = $('s5-question');
    var question = (qEl && qEl.value ? qEl.value : '').trim() ||
      '请基于当前皮肤档案与图谱证据，解释专家规则的主要结论，列出关键依据，并指出需要注意的风险。';
    var userPrompt = '以下是本次分析的全部证据（请只依据它们回答）：\n\n' + ctx + '\n\n【用户问题】\n' + question;
    var btn = $('s5-ask');
    asking = true;
    if (btn) btn.disabled = true;
    setAiStatus('正在请求 ' + MODEL + '…', false);
    setAnswerHtml('<div class="s5-muted">正在请求 ' + esc(MODEL) + '，请稍候…</div>');
    try {
      var resp = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + key
        },
        body: JSON.stringify({
          model: MODEL,
          temperature: 0.2,
          stream: false,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userPrompt }
          ]
        })
      });
      var raw = await resp.text();
      var data = null;
      try { data = JSON.parse(raw); } catch (e) { data = null; }
      if (!resp.ok) {
        var errMsg = 'HTTP ' + resp.status;
        if (data && data.error && data.error.message) errMsg += '：' + data.error.message;
        else if (raw) errMsg += '：' + raw.slice(0, 240);
        throw new Error(errMsg);
      }
      var text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (!text) throw new Error('模型未返回内容');
      setAnswerHtml('<div class="s5-answer-note">AI 回答（' + esc(MODEL) + '，仅基于本次上下文；需与本地规则和证据交叉核对）</div><div>' + esc(text) + '</div>');
      setAiStatus('完成', false);
    } catch (e) {
      setAnswerHtml('<div class="s5-answer-error">AI 请求失败：' + esc(e && e.message ? e.message : e) + '</div><div class="s5-answer-note">请检查 API Key、账户余额/额度、网络或请求频率；本地规则解释仍可用。</div>');
      setAiStatus('请求失败', true);
    } finally {
      asking = false;
      if (btn) btn.disabled = false;
    }
  }

  function initExpertUI() {
    var keyInput = $('s5-api-key');
    updateKeyState();
    if (keyInput) {
      keyInput.value = getStoredKey();
    }
    var saveBtn = $('s5-save-key');
    if (saveBtn) saveBtn.addEventListener('click', function () {
      var v = ($('s5-api-key') && $('s5-api-key').value || '').trim();
      if (!v) { setStoredKey(''); updateKeyState(); setAiStatus('未保存 Key', false); return; }
      setStoredKey(v);
      updateKeyState();
      setAiStatus('Key 已保存到本浏览器 localStorage', false);
    });
    var clearBtn = $('s5-clear-key');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      setStoredKey('');
      if ($('s5-api-key')) $('s5-api-key').value = '';
      updateKeyState();
      setAiStatus('Key 已清除', false);
    });
    var askBtn = $('s5-ask');
    if (askBtn) askBtn.addEventListener('click', askAI);
    var copyBtn = $('s5-copy-prompt');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var q = $('s5-question') && $('s5-question').value ? $('s5-question').value.trim() : '';
      var text = SYSTEM_PROMPT + '\n\n' + (lastContext || '') + (q ? '\n\n【用户问题】\n' + q : '');
      copyText(text).then(function () {
        setAiStatus('已复制上下文 Prompt', false);
      }).catch(function () {
        if ($('s5-ctx-details')) $('s5-ctx-details').open = true;
        setAiStatus('自动复制失败，请展开下方上下文手动复制', true);
      });
    });

    // 包装 s4 优化器的更新入口，保证皮肤档案/候选变化后专家面板同步
    var origUpdate = window.S4_UPDATE;
    window.S4_UPDATE = function () {
      var r = origUpdate ? origUpdate.apply(this, arguments) : undefined;
      scheduleRender();
      return r;
    };
    // s4_optimizer 的候选勾选只调用 renderOutput；用事件委托捕捉 change 后刷新专家面板
    var panel = $('s4-panel');
    if (panel) {
      panel.addEventListener('change', function (ev) {
        if (ev.target && ev.target.matches && ev.target.matches('input[data-s4-cand]')) scheduleRender();
      });
    }
    scheduleRender();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initExpertUI);
  } else {
    initExpertUI();
  }
})();
