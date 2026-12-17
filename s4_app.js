(function () {
  'use strict';

  const G = window.S3_GRAPH;
  const formEl = document.getElementById('profile-form');
  const resultsBody = document.getElementById('results-body');
  const summaryEl = document.getElementById('summary');
  const metaEl = document.getElementById('result-meta');
  const detailEl = document.getElementById('profile-detail');

  if (!G || !Array.isArray(G.nodes) || !Array.isArray(G.rels)) {
    if (resultsBody) resultsBody.innerHTML = '<div class="empty-state">图谱数据未加载：请确认 s3_graph_data.js 与 index.html 在同一文件夹。</div>';
    return;
  }

  const nodes = G.nodes;
  const rels = G.rels;
  const byId = new Map(nodes.map(n => [n.id, n]));

  // 当前图谱（按《化妆品安全技术规范》筛选后）没有节点，但仍在“步骤1 皮肤档案采集表”中定义的选项。
  // 这里用虚拟节点明确标出“证据缺口”，不伪造图谱数据。
  const VIRTUAL = {};

  const AUX_ROLES = {
    '卡波姆': '增稠/稳定（阴离子型）',
    'EDTA二钠': '螯合/稳定',
    '丙二醇': '保湿/溶剂',
    '甘油': '保湿'
  };

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function nodeName(id) {
    const n = byId.get(id) || VIRTUAL[id];
    return n ? n.name : id;
  }

  function outRels(id, relation) {
    return rels.filter(r => r.from_id === id && (!relation || r.relation === relation));
  }

  function findRel(from, relation, to) {
    return rels.find(r => r.from_id === from && r.relation === relation && r.to_id === to) || null;
  }

  function propText(rel) {
    if (!rel || !rel.props) return '';
    return String(rel.props).split(/[;；]/).map(s => s.trim()).filter(Boolean).join('；');
  }

  function fieldOfDef(definition, key) {
    const m = new RegExp(key + '=([^;；]+)').exec(definition || '');
    return m ? m[1].trim() : '';
  }

  function formClassOf(formId) {
    const n = byId.get(formId);
    const explicit = fieldOfDef(n && n.definition, 'form_class');
    if (explicit) return explicit;
    return (n && n.name && n.name.indexOf('淋洗') >= 0) ? '淋洗类' : '驻留类';
  }

  const ruleOwner = new Map();
  rels.forEach(r => { if (r.relation === 'HAS_RULE') ruleOwner.set(r.to_id, r.from_id); });

  function rulesOf(ingId) {
    return outRels(ingId, 'HAS_RULE').map(r => byId.get(r.to_id)).filter(Boolean);
  }

  function ctOfRule(ruleId) {
    const r = outRels(ruleId, 'CLASSIFIED_AS')[0];
    return r ? r.to_id : null;
  }

  function ctOfIng(ingId) {
    for (const rule of rulesOf(ingId)) {
      const ct = ctOfRule(rule.id);
      if (ct) return ct;
    }
    return null;
  }

  function membersOf(parentId) {
    return rels
      .filter(r => r.relation === 'BELONGS_TO' && r.to_id === parentId)
      .map(r => {
        const rule = byId.get(r.from_id);
        const owner = ruleOwner.get(r.from_id);
        const ing = byId.get(owner);
        return rule && ing ? { rule: rule, ing: ing } : null;
      })
      .filter(Boolean);
  }

  const ingredientNodes = nodes.filter(n => n.type === 'Ingredient');
  const activeIds = ingredientNodes
    .filter(n => outRels(n.id, 'TREATS_ACNE_TYPE').length > 0)
    .map(n => n.id);
  const preservativeRoots = ingredientNodes.filter(n => ctOfIng(n.id) === 'CT-003');
  const bannedNodes = ingredientNodes.filter(n => ctOfIng(n.id) === 'CT-004');
  const ahaMembers = membersOf('ING-002');
  const parabenMembers = membersOf('ING-009');
  const groupMemberIds = new Set([...ahaMembers, ...parabenMembers].map(x => x.ing.id));
  const auxNodes = ingredientNodes.filter(n =>
    activeIds.indexOf(n.id) < 0 &&
    !groupMemberIds.has(n.id) &&
    ctOfIng(n.id) !== 'CT-003' &&
    ctOfIng(n.id) !== 'CT-004'
  );

  function readProfile() {
    const radio = name => {
      const el = formEl.querySelector('input[name="' + name + '"]:checked');
      return el ? el.value : '';
    };
    const checks = name => Array.from(formEl.querySelectorAll('input[name="' + name + '"]:checked')).map(el => el.value);
    return {
      skin: radio('skin'),
      acne: radio('acne'),
      severity: radio('severity'),
      sensitivity: radio('sensitivity'),
      form: radio('form'),
      goals: checks('goal'),
      populations: checks('pop'),
      current: checks('current')
    };
  }

  function selectedIdsOf(p) {
    return new Set([p.skin, p.acne, p.severity, p.sensitivity, p.form, ...p.goals, ...p.populations].filter(Boolean));
  }

  function ruleSummary(rule) {
    if (!rule) return '';
    const nameHasLimit = String(rule.name || '').indexOf('≤') >= 0;
    const limit = (rule.limit_value && !nameHasLimit) ? '≤ ' + rule.limit_value + (rule.unit || '') : '';
    const bits = [];
    if (limit) bits.push('<span class="limit">' + esc(limit) + '</span>');
    if (rule.conditions) bits.push(esc(rule.conditions));
    if (rule.source) bits.push('来源：' + esc(rule.source));
    return '<b>' + esc(rule.name) + '</b>' + (bits.length ? ' · ' + bits.join(' · ') : '');
  }

  function activeRulesFor(ing, formId) {
    const all = rulesOf(ing.id).filter(r => r.type === 'Rule' && r.rule_type !== '组分明细');
    if (ing.id === 'ING-001') {
      const fc = formClassOf(formId);
      // RULE-001 同时覆盖驻留类与淋洗类肤用；淋洗类发用（RULE-002）仅在发用剂型使用。
      const selected = fc === '淋洗类'
        ? (all.find(r => String(r.conditions || '').indexOf('淋洗类肤用') >= 0) || all[0])
        : (all.find(r => String(r.conditions || '').indexOf('驻留类') >= 0) || all[0]);
      return selected ? [selected] : [];
    }
    return all;
  }

  function evaluateActive(ing, p) {
    const selected = selectedIdsOf(p);
    const contraRels = outRels(ing.id, 'CONTRAINDICATED_FOR').filter(r => selected.has(r.to_id));
    const cautionRels = outRels(ing.id, 'CAUTION_FOR').filter(r => selected.has(r.to_id));
    const contraTargets = new Set(contraRels.map(r => r.to_id));
    const cautionTargets = new Set(cautionRels.map(r => r.to_id));

    const matches = [];
    const gaps = [];

    function addMatch(relation, targetId, label) {
      const rel = findRel(ing.id, relation, targetId);
      if (!rel) return false;
      matches.push({ label: label, targetId: targetId, rel: rel });
      return true;
    }

    // 肤质
    if (VIRTUAL[p.skin]) {
      gaps.push({ label: '肤质', text: '图谱未建立「' + ing.name + '」对「' + VIRTUAL[p.skin].name + '」的适用关系', note: VIRTUAL[p.skin].note });
    } else if (!addMatch('SUITABLE_FOR', p.skin, '肤质')) {
      gaps.push({ label: '肤质', text: '图谱未建立「' + ing.name + ' → ' + nodeName(p.skin) + '」的 SUITABLE_FOR 关系' });
    }

    // 痤疮类型
    const acneOk = addMatch('TREATS_ACNE_TYPE', p.acne, '痤疮类型');
    if (!acneOk) {
      gaps.push({ label: '痤疮类型', text: '图谱未建立「' + ing.name + ' → ' + nodeName(p.acne) + '」的 TREATS_ACNE_TYPE 关系' });
    }

    // 严重程度（若被禁忌边覆盖，不重复作为正向匹配）
    if (!contraTargets.has(p.severity)) {
      if (!addMatch('SUITABLE_FOR_SEVERITY', p.severity, '严重程度')) {
        gaps.push({ label: '严重程度', text: '图谱未建立「' + ing.name + ' → ' + nodeName(p.severity) + '」的适用关系' });
      }
    }

    // 敏感性
    if (!contraTargets.has(p.sensitivity)) {
      if (!addMatch('SUITABLE_FOR', p.sensitivity, '敏感性')) {
        if (!cautionTargets.has(p.sensitivity)) {
          gaps.push({ label: '敏感性', text: '图谱未建立「' + ing.name + ' → ' + nodeName(p.sensitivity) + '」的适用或慎用关系' });
        }
      }
    }

    // 目标（可多选）
    for (const goalId of p.goals) {
      if (VIRTUAL[goalId]) {
        gaps.push({ label: '目标', text: '图谱未收录「' + VIRTUAL[goalId].name + '」节点及 ACHIEVES_GOAL 关系（证据缺口）' });
      } else if (!addMatch('ACHIEVES_GOAL', goalId, '目标')) {
        gaps.push({ label: '目标', text: '图谱未建立「' + ing.name + ' → ' + nodeName(goalId) + '」的 ACHIEVES_GOAL 关系' });
      }
    }

    // 剂型
    if (!addMatch('USABLE_IN_FORM', p.form, '剂型')) {
      gaps.push({ label: '剂型', text: '图谱未建立「' + ing.name + ' → ' + nodeName(p.form) + '」的 USABLE_IN_FORM 关系' });
    }

    // 图谱慎用边
    const cautions = cautionRels.map(r => ({ label: nodeName(r.to_id), note: propText(r), rel: r }));

    // 专家规则：用于图谱未覆盖或图谱明确留白的边界情况，会明确标注“专家规则”。
    const expertContra = [];
    const expertCaution = [];
    if (ing.id === 'ING-002' && p.populations.indexOf('POP-01') >= 0) {
      expertContra.push('3岁以下儿童：AHA 类去角质成分不建议使用（专家安全规则；规范没有水杨酸式的明确人群条款）');
    }
    if (p.populations.indexOf('POP-02') >= 0 && !cautionTargets.has('POP-02')) {
      expertCaution.push('孕期：高浓度/大面积使用前咨询医生（专家安全规则）');
    }
    if (p.populations.indexOf('POP-03') >= 0 && !cautionTargets.has('POP-03')) {
      expertCaution.push('哺乳期：使用前咨询医生，避开乳头/破损皮肤（专家安全规则）');
    }
    if (p.populations.indexOf('POP-04') >= 0 && !cautionTargets.has('POP-04')) {
      expertCaution.push('有过敏史/过敏体质：使用前做局部试用（专家安全规则）');
    }

    const contras = contraRels.map(r => ({ target: nodeName(r.to_id), note: propText(r), rel: r }));
    const forbidden = contraRels.length > 0 || expertContra.length > 0;

    let status = 'recommended';
    if (forbidden) status = 'forbidden';
    else if (VIRTUAL[p.skin] || !acneOk) status = 'not_recommended';
    else if (cautions.length > 0 || expertCaution.length > 0 || gaps.length > 0 || matches.length === 0) status = 'caution';

    let score = 55 + 5 * matches.length - 8 * (cautions.length + expertCaution.length) - 3 * gaps.length;
    if (status === 'forbidden') score = 0;
    else if (status === 'not_recommended') score = Math.min(score, 29);
    score = Math.max(0, Math.min(100, Math.round(score)));

    return {
      ing: ing,
      status: status,
      score: score,
      matches: matches,
      gaps: gaps,
      cautions: cautions,
      expertCaution: expertCaution,
      contras: contras,
      expertContra: expertContra,
      rules: activeRulesFor(ing, p.form),
      members: membersOf(ing.id),
      formClass: formClassOf(p.form)
    };
  }

  function evaluateSupport(ing, p) {
    const formRel = findRel(ing.id, 'USABLE_IN_FORM', p.form);
    const goalHits = outRels(ing.id, 'ACHIEVES_GOAL').filter(r => p.goals.indexOf(r.to_id) >= 0);
    const selected = selectedIdsOf(p);
    const cautions = outRels(ing.id, 'CAUTION_FOR').filter(r => selected.has(r.to_id));
    const note = fieldOfDef(ing.definition, '注意');
    return {
      ing: ing,
      role: ing.role || AUX_ROLES[ing.name] || String(ing.definition || '').split(/[；;]/)[0] || '辅助成分',
      formOk: !!formRel,
      formRel: formRel,
      goalHits: goalHits,
      cautions: cautions,
      note: note
    };
  }

  function evaluatePreservative(root, p) {
    const rules = rulesOf(root.id).filter(r => r.type === 'Rule');
    const rule = rules.find(r => r.rule_type === '准用防腐剂') || rules[0] || null;
    const members = membersOf(root.id);
    const selected = selectedIdsOf(p);
    const cautions = outRels(root.id, 'CAUTION_FOR').filter(r => selected.has(r.to_id));
    const memberCautions = [];
    members.forEach(m => {
      outRels(m.ing.id, 'CAUTION_FOR').filter(r => selected.has(r.to_id)).forEach(r => {
        memberCautions.push({ member: m.ing.name, target: nodeName(r.to_id), note: propText(r) });
      });
    });
    return {
      root: root,
      rule: rule,
      members: members,
      cautions: cautions,
      memberCautions: memberCautions,
      note: fieldOfDef(root.definition, '注意')
    };
  }

  function parseCompat(node) {
    const def = node.definition || '';
    return {
      pair: String(node.name || '').split('·')[0].split('×').map(s => s.trim()).filter(Boolean),
      kind: fieldOfDef(def, '关系') || '提示',
      condition: fieldOfDef(def, '条件') || '—',
      action: fieldOfDef(def, '处置') || '—',
      label: String(node.name || '').split('·').slice(1).join('·')
    };
  }

  function profilePills(p) {
    const items = [
      ['肤质', nodeName(p.skin), VIRTUAL[p.skin] ? 'warn' : ''],
      ['痤疮', nodeName(p.acne), ''],
      ['严重度', nodeName(p.severity), p.severity === 'SEV-03' ? 'bad' : (p.severity === 'SEV-02' ? 'warn' : '')],
      ['敏感性', nodeName(p.sensitivity), p.sensitivity === 'SENS-01' || p.sensitivity === 'SENS-04' ? 'bad' : (p.sensitivity === 'SENS-02' ? 'warn' : 'ok')],
      ['剂型', nodeName(p.form), '']
    ];
    const html = items.map(it => '<span class="pill ' + it[2] + '"><strong>' + esc(it[0]) + '</strong> ' + esc(it[1]) + '</span>');
    if (p.goals.length) {
      html.push('<span class="pill info"><strong>目标</strong> ' + esc(p.goals.map(nodeName).join('、')) + '</span>');
    }
    if (p.populations.length) {
      html.push('<span class="pill warn"><strong>限制人群</strong> ' + esc(p.populations.map(nodeName).join('、')) + '</span>');
    } else {
      html.push('<span class="pill"><strong>限制人群</strong> 无</span>');
    }
    if (p.current.length) {
      html.push('<span class="pill"><strong>当前在用</strong> ' + esc(p.current.join('、')) + '</span>');
    }
    return html.join('');
  }

  function pathLine(rel) {
    if (!rel) return '';
    return '<div class="path-line"><code>' + esc(rel.from_id) + '</code> <span class="rel">— ' + esc(rel.relation) + ' →</span> <code>' + esc(rel.to_id) + '</code> ' + esc(nodeName(rel.to_id)) + ' <span class="src">' + esc(propText(rel)) + '</span></div>';
  }

  function matchItems(a, p) {
    if (!a.matches.length) {
      return '<div class="empty">当前选择下没有正向匹配边。</div>';
    }
    return '<ul>' + a.matches.map(m => {
      const target = VIRTUAL[m.targetId] ? VIRTUAL[m.targetId].name : nodeName(m.targetId);
      const note = propText(m.rel);
      return '<li><b>' + esc(m.label) + '</b>：' + esc(target) + (note ? ' <span class="member-note">(' + esc(note) + ')</span>' : '') + '</li>';
    }).join('') + '</ul>';
  }

  function cautionItems(a) {
    const arr = [];
    a.cautions.forEach(c => {
      arr.push('<li><b>' + esc(c.label) + '</b>：' + esc(c.note || '图谱标注为慎用') + '</li>');
    });
    a.expertCaution.forEach(t => arr.push('<li><b>专家规则</b>：' + esc(t) + '</li>'));
    if (!arr.length) return '';
    return '<ul>' + arr.join('') + '</ul>';
  }

  function gapItems(a) {
    if (!a.gaps.length) return '';
    return '<ul>' + a.gaps.map(g => '<li><b>' + esc(g.label) + '</b>：' + esc(g.text) + (g.note ? '<br><span class="member-note">' + esc(g.note) + '</span>' : '') + '</li>').join('') + '</ul>';
  }

  function activeCard(a, p) {
    const ing = a.ing;
    const badge = a.status === 'recommended'
      ? '<span class="badge ok">推荐</span>'
      : '<span class="badge warn">谨慎可用</span>';
    const tags = [];
    tags.push('<span class="badge ' + (a.status === 'recommended' ? 'ok' : 'warn') + '">' + (a.status === 'recommended' ? '正向匹配' : '证据缺口/慎用') + '</span>');
    if (ing.kind === '类别') tags.push('<span class="badge info">类别 / 组</span>');
    if (ing.kind === '单体') tags.push('<span class="badge gray">单体</span>');
    const rulesHtml = a.rules.length
      ? a.rules.map(r => ruleSummary(r)).join('<br>')
      : '<span class="member-note">没有可显示的法规模板</span>';
    let membersHtml = '';
    if (a.members.length) {
      membersHtml = '<details class="members" open><summary>组分明细（' + a.members.length + ' 种）：' + esc(a.members.map(m => m.ing.name).join('、')) + '</summary><div class="member-list">' +
        a.members.map(m => '<div class="member-row"><b>' + esc(m.ing.name) + '</b><div>' + ruleSummary(m.rule) + '</div></div>').join('') +
        '</div></details>';
    }
    const refRels = outRels(ing.id, 'EVIDENCED_BY')
      .map(r => ({ rel: r, node: byId.get(r.to_id) }))
      .filter(x => x.node && x.node.type === 'Reference');
    const refHtml = refRels.length
      ? '<details class="evidence"><summary>参考资料（' + refRels.length + '）</summary><div class="path-list">' + refRels.map(x => {
          const u = x.node.url ? ' <a class="ref-link" href="' + esc(x.node.url) + '" target="_blank" rel="noopener">原文 ↗</a>' : '';
          return '<div class="path-line"><b>' + esc(x.node.name) + '</b>' + u + ' <span class="src">' + esc(x.node.definition || '') + '</span></div>';
        }).join('') + '</div></details>'
      : '';
    const evidenceRels = [];
    a.matches.forEach(m => evidenceRels.push(m.rel));
    a.cautions.forEach(c => { if (c.rel) evidenceRels.push(c.rel); });
    a.contras.forEach(c => { if (c.rel) evidenceRels.push(c.rel); });
    const unique = [];
    const seen = new Set();
    evidenceRels.forEach(r => { if (r && !seen.has(r.id)) { seen.add(r.id); unique.push(r); } });
    const evidenceHtml = unique.length
      ? '<details class="evidence"><summary>查看图谱依据路径（' + unique.length + ' 条）</summary><div class="path-list">' + unique.map(pathLine).join('') + '</div></details>'
      : '';
    const cautionBox = a.cautions.length || a.expertCaution.length
      ? '<div class="match-box amber"><h4>慎用 / 警示</h4>' + cautionItems(a) + '</div>'
      : '<div class="match-box"><h4>慎用 / 警示</h4><div class="empty">无</div></div>';
    const gapBox = a.gaps.length
      ? '<div class="match-box amber"><h4>证据缺口</h4>' + gapItems(a) + '</div>'
      : '<div class="match-box"><h4>证据缺口</h4><div class="empty">无</div></div>';
    return '<article class="card ' + (a.status === 'recommended' ? '' : 'caution') + '">' +
      '<div class="card-top"><div><h3>' + esc(ing.name) + (ing.en_name ? '<span class="en">' + esc(ing.en_name) + '</span>' : '') + '</h3><div class="chips">' + badge + tags.join('') + '</div></div>' +
      '<div class="score"><b>' + a.score + '</b><span>匹配度（规则参考）</span></div></div>' +
      '<div class="rule-box"><b>法规限量 / 约束</b><br>' + rulesHtml + '</div>' +
      '<div class="source-line"><b>原料资料</b>：' + esc(ing.source || '—') + '</div>' +
      '<div class="match-grid">' +
        '<div class="match-box"><h4>正向匹配（' + a.matches.length + '）</h4>' + matchItems(a, p) + '</div>' +
        '<div class="match-box"><h4>当前剂型</h4><div class="member-row"><b>' + esc(nodeName(p.form)) + '</b><div>' + esc(a.formClass) + ' · 通过 USABLE_IN_FORM 关系</div></div></div>' +
        cautionBox + gapBox +
      '</div>' + membersHtml + evidenceHtml + refHtml + '</article>';
  }

  function excludedItem(a) {
    const reasons = [];
    a.contras.forEach(c => reasons.push('<b>禁忌</b>：' + esc(c.target) + (c.note ? ' · ' + esc(c.note) : '') + ' <span class="chip bad">' + esc(c.rel ? c.rel.relation : '') + '</span>'));
    a.expertContra.forEach(t => reasons.push('<b>专家规则（禁忌）</b>：' + esc(t)));
    a.gaps.forEach(g => reasons.push('<b>' + esc(g.label) + '</b>：' + esc(g.text) + (g.note ? ' ' + esc(g.note) : '')));
    if (!reasons.length) reasons.push('在当前档案下缺少足够的正向匹配证据。');
    const isForbidden = a.status === 'forbidden';
    return '<div class="excluded-item ' + (isForbidden ? '' : 'soft') + '"><h4>' + esc(a.ing.name) +
      '<span class="badge ' + (isForbidden ? 'bad' : 'warn') + '">' + (isForbidden ? '禁用 / 禁忌' : '不推荐') + '</span>' +
      '<span class="badge gray">匹配度 ' + a.score + '</span></h4><ul>' + reasons.map(x => '<li>' + x + '</li>').join('') + '</ul></div>';
  }

  function supportCard(s, p) {
    const goalText = s.goalHits.length
      ? '<p class="goalmatch">匹配目标：' + esc(s.goalHits.map(r => nodeName(r.to_id)).join('、')) + ' · ' + esc(propText(s.goalHits[0])) + '</p>'
      : '';
    const warn = [];
    if (s.note) warn.push(s.note);
    s.cautions.forEach(c => warn.push('慎用（' + nodeName(c.to_id) + '）：' + propText(c)));
    return '<div class="support-card"><h4>' + esc(s.ing.name) + ' <span class="badge gray">' + esc(s.role) + '</span></h4>' +
      '<p>' + esc(s.ing.definition || '') + '</p>' +
      '<p class="role">剂型适配：' + esc(nodeName(p.form)) + ' <span class="badge ok">USABLE_IN_FORM</span></p>' +
      goalText + (warn.length ? '<p class="warnline">注意：' + esc(warn.join('；')) + '</p>' : '') +
      '</div>';
  }

  function preservativeRow(info, p) {
    const root = info.root;
    const rule = info.rule;
    const limit = rule && rule.limit_value ? '≤ ' + rule.limit_value + (rule.unit || '') : '—';
    const cond = rule ? (rule.conditions || '—') : '—';
    const source = rule && rule.source ? '<small>来源：' + esc(rule.source) + '</small>' : '';
    let extra = '';
    if (info.note) extra += '<br><small>注意：' + esc(info.note) + '</small>';
    info.cautions.forEach(c => {
      extra += '<br><span class="chip warn">慎用：' + esc(nodeName(c.to_id)) + ' · ' + esc(propText(c)) + '</span>';
    });
    info.memberCautions.forEach(c => {
      extra += '<br><span class="chip warn">' + esc(c.member) + '：' + esc(c.target) + ' ' + esc(c.note) + '</span>';
    });
    const members = info.members.length
      ? '<div class="chip-line">' + info.members.map(m => '<span class="chip" title="' + esc(m.rule ? m.rule.conditions || '' : '') + '">' + esc(m.ing.name) + '</span>').join('') + '</div>'
      : '—';
    const detail = info.members.length
      ? '<details class="members"><summary>查看明细限量（' + info.members.length + '）</summary><div class="member-list">' +
        info.members.map(m => '<div class="member-row"><b>' + esc(m.ing.name) + '</b><div>' + (m.rule ? ruleSummary(m.rule) : '—') + '</div></div>').join('') +
        '</div></details>'
      : '';
    return '<tr><td class="name">' + esc(root.name) + (root.kind === '类别' ? '<br><small>按类别管理</small>' : '') + '</td>' +
      '<td class="limit">' + esc(limit) + '</td>' +
      '<td class="cond">' + esc(cond) + '<br>' + source + extra + '</td>' +
      '<td>' + members + detail + '</td></tr>';
  }

  function compatStatus(rule, p, availableActives, availableSupports) {
    const info = parseCompat(rule);
    const ingredientNames = new Set(ingredientNodes.map(n => n.name));
    const missing = info.pair.filter(name => !ingredientNames.has(name));
    const chosen = new Set([...p.current, ...availableActives.map(a => a.ing.name), ...(availableSupports || []).map(s => s.ing.name)]);
    const both = info.pair.every(name => chosen.has(name));
    return { info: info, missing: missing, both: both, chosen: chosen };
  }

  function showProfileDetail(p) {
    if (!detailEl) return;
    detailEl.innerHTML = '<b>当前档案</b><br>' + profilePills(p);
  }

  function renderSummary(p, actives, supportAvail) {
    if (!summaryEl) return;
    const rec = actives.filter(a => a.status === 'recommended');
    const caution = actives.filter(a => a.status === 'caution');
    const bad = actives.filter(a => a.status === 'forbidden' || a.status === 'not_recommended');
    const alertList = [];
    if (p.severity === 'SEV-03') {
      alertList.push('<div class="alert red"><span class="ico">!</span><div><b>重度痤疮：</b>结节、囊肿或大面积炎症建议优先到皮肤科就诊；化妆品只能做辅助，不应单独处理。</div></div>');
    }
    if (VIRTUAL[p.skin]) {
      alertList.push('<div class="alert blue"><span class="ico">i</span><div><b>' + esc(VIRTUAL[p.skin].name) + '：</b>' + esc(VIRTUAL[p.skin].note) + '</div></div>');
    }
    const profileText = profilePills(p);
    summaryEl.innerHTML =
      '<div class="summary-grid">' +
        '<div class="stat ok"><b>' + rec.length + '</b><span>可推荐活性</span></div>' +
        '<div class="stat warn"><b>' + caution.length + '</b><span>需谨慎 / 证据不完整</span></div>' +
        '<div class="stat bad"><b>' + bad.length + '</b><span>不推荐 / 禁忌</span></div>' +
        '<div class="stat"><b>' + supportAvail.length + '</b><span>剂型适配辅助成分</span></div>' +
      '</div>' +
      '<div class="profile-strip">' + profileText + '</div>' +
      alertList.join('');
  }

  function renderResults() {
    const p = readProfile();
    showProfileDetail(p);
    const actives = activeIds.map(id => evaluateActive(byId.get(id), p));
    const supports = auxNodes.map(ing => evaluateSupport(ing, p));
    const supportAvail = supports.filter(s => s.formOk);
    const supportBad = supports.filter(s => !s.formOk);
    const preservatives = preservativeRoots.map(root => evaluatePreservative(root, p));
    const availableActives = actives.filter(a => a.status === 'recommended' || a.status === 'caution');

    renderSummary(p, actives, supportAvail);
    if (metaEl) {
      metaEl.textContent = '图谱 ' + nodes.length + ' 节点 / ' + rels.length + ' 关系 · 已按《化妆品安全技术规范》筛选成分';
    }

    const rec = actives.filter(a => a.status === 'recommended');
    const caution = actives.filter(a => a.status === 'caution');
    const bad = actives.filter(a => a.status === 'forbidden' || a.status === 'not_recommended');

    let html = '';

    if (!rec.length && !caution.length) {
      html += '<div class="empty-state">在当前皮肤档案与图谱约束下，没有可推荐的活性酸。可以优先考虑剂型适配的辅助保湿/溶剂成分，或调整档案选项；重度炎症请先就医。</div>';
    }

    if (rec.length) {
      html += '<section class="block"><h3 class="section-title">推荐活性成分 <span class="count">' + rec.length + ' 项 · 有正向匹配且无禁忌</span></h3><div class="cards">' + rec.map(a => activeCard(a, p)).join('') + '</div></section>';
    }
    if (caution.length) {
      html += '<section class="block"><h3 class="section-title">谨慎可用 / 证据不完整 <span class="count">' + caution.length + ' 项 · 有缺口或慎用警示</span></h3><p class="section-sub">证据缺口不会被隐藏；请结合实际情况或咨询专业人士。</p><div class="cards">' + caution.map(a => activeCard(a, p)).join('') + '</div></section>';
    }

    if (bad.length) {
      html += '<section class="block"><h3 class="section-title">本次档案不推荐 / 禁忌 <span class="count">' + bad.length + ' 项 · 命中禁用/禁忌/适用关系缺失</span></h3><div class="excluded-list">' + bad.map(excludedItem).join('') + '</div></section>';
    }

    // 辅助成分（剂型适配）
    html += '<section class="block"><h3 class="section-title">剂型适配的辅助成分 <span class="count">' + supportAvail.length + ' 项</span></h3><p class="section-sub">按剂型（USABLE_IN_FORM）筛选；不把它们当祛痘活性，只作为配方支持。</p>';
    if (supportAvail.length) {
      html += '<div class="support-grid">' + supportAvail.map(s => supportCard(s, p)).join('') + '</div>';
    } else {
      html += '<div class="empty-state">当前剂型下图谱没有可用的辅助成分。</div>';
    }
    if (supportBad.length) {
      html += '<p class="section-sub">剂型不适配（未列入可用原料集合）：' + esc(supportBad.map(s => s.ing.name + '（' + s.role + '）').join('、')) + '</p>';
    }
    html += '</section>';

    // 准用防腐剂
    html += '<section class="block"><h3 class="section-title">可选防腐体系（按需） <span class="count">' + preservatives.length + ' 个主条目 · 属于准用防腐剂</span></h3><p class="section-sub">防腐剂不是祛痘活性成分，仅在配方需要时按法规限量使用；明细组分同样必须满足限量。</p>' +
      '<table class="simple-table"><thead><tr><th>防腐剂</th><th>法规限量</th><th>条件 / 备注</th><th>组分明细</th></tr></thead><tbody>' +
      preservatives.map(info => preservativeRow(info, p)).join('') + '</tbody></table></section>';

    // 禁用
    html += '<section class="block"><h3 class="section-title">规范禁用组分（硬红线） <span class="count">' + bannedNodes.length + ' 项 · 出现在限用表中与否均不得使用</span></h3><p class="section-sub">《化妆品安全技术规范》表1 禁用目录中的祛痘相关高发违法添加物；与档案无关，始终排除。</p><div class="banned-grid">' +
      bannedNodes.map(n => '<div class="banned-card"><b>' + esc(n.name) + '</b>' + esc((n.definition || '').replace(/^禁用组分（[^）]*）[；;]?\s*/, '')) + (n.source ? '<small>' + esc(n.source) + '</small>' : '') + '</div>').join('') +
      '</div></section>';

    // 配伍规则
    const compatNodes = nodes.filter(n => n.type === 'Compatibility');
    const compatChecked = compatNodes.map(rule => compatStatus(rule, p, availableActives, supportAvail));
    const triggered = compatChecked.filter(c => c.both);
    let compatHtml = '';
    if (triggered.length) {
      compatHtml = triggered.map(c => {
        const rel = c.info.kind === '冲突' ? 'red' : (c.info.kind === '协同' ? 'green' : 'blue');
        return '<div class="alert ' + rel + '"><span class="ico">' + (c.info.kind === '冲突' ? '!' : '✓') + '</span><div><b>' + esc(c.info.pair.join(' × ')) + '（' + esc(c.info.kind) + '）</b><br>条件：' + esc(c.info.condition) + '；处置：' + esc(c.info.action) + '</div></div>';
      }).join('');
    } else {
      compatHtml = '<div class="alert blue"><span class="ico">i</span><div>当前已选/推荐原料之间没有命中图谱中的配伍规则（COMPAT）。</div></div>';
    }
    html += '<section class="block"><h3 class="section-title">配伍规则检查 <span class="count">' + compatNodes.length + ' 条图谱规则</span></h3>' + compatHtml +
      '<details class="evidence"><summary>查看全部配伍规则（含已筛除原料的规则）</summary><div class="path-list">' +
      compatChecked.map(c => {
        const info = c.info;
        let note = '';
        if (c.missing.length) note = ' · 当前规范图谱未包含：' + esc(c.missing.join('、')) + '（无法在本图谱中评估）';
        else if (!c.both) note = ' · 当前选择未同时包含该组合';
        else note = ' · 当前选择命中该规则';
        return '<div class="path-line"><b>' + esc(info.pair.join(' × ')) + '</b> · ' + esc(info.kind) + ' · 条件：' + esc(info.condition) + ' · 处置：' + esc(info.action) + note + '</div>';
      }).join('') + '</div></details></section>';

    // 证据来源（网络 + 本地资料）
    const refNodes = nodes.filter(n => n.type === 'Reference');
    html += '<section class="block"><h3 class="section-title">网络与本地证据来源 <span class="count">' + refNodes.length + ' 条</span></h3>' +
      '<p class="section-sub">AAD / DermNet / Cochrane / PubMed 与本地原料库、产品资料、法规文件；用于核对新增成分与关系。</p>' +
      '<div class="ref-list">' + refNodes.map(n => {
        const link = n.url ? ' <a class="ref-link" href="' + esc(n.url) + '" target="_blank" rel="noopener">原文 ↗</a>' : '';
        return '<div class="ref-item"><b>' + esc(n.name) + '</b>' + link + '<div class="member-note">' + esc(n.definition || '') + '</div></div>';
      }).join('') + '</div></section>';

    // 市售产品证据（核心成分关系）
    const productNodes = nodes.filter(n => n.type === 'Product');
    html += '<section class="block"><h3 class="section-title">市售产品证据 <span class="count">' + productNodes.length + ' 款</span></h3>' +
      '<p class="section-sub">来自已有祛痘产品资料；展示产品—核心成分 CONTAINS 关系，评分与销量为原资料记录。</p>' +
      '<div class="simple-table-wrap"><table class="simple-table"><thead><tr><th>产品</th><th>评分</th><th>销量</th><th>剂型</th><th>核心成分（CONTAINS）</th></tr></thead><tbody>' +
      productNodes.map(prod => {
        const names = outRels(prod.id, 'CONTAINS').map(r => nodeName(r.to_id));
        return '<tr><td class="name">' + esc(prod.name) + '</td><td>' + esc(prod.score || '—') + '</td><td>' + esc(prod.sales || '—') + '</td><td>' + esc(prod.form || '—') + '</td><td>' + esc(names.join('、') || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>';

    // 成分间直接关联（协同/冲突）
    const pairRels = rels.filter(r => r.relation === 'SYNERGIZES_WITH' || r.relation === 'CONFLICTS_WITH');
    html += '<section class="block"><h3 class="section-title">成分间直接关联 <span class="count">' + pairRels.length + ' 条</span></h3>' +
      '<p class="section-sub">增强版新增的原料对关系：协同（SYNERGIZES_WITH）/ 冲突（CONFLICTS_WITH）；可在卡片依据路径中查看。</p>' +
      '<details class="evidence" open><summary>查看全部直接关联</summary><div class="path-list">' +
      pairRels.map(r => {
        const kind = r.relation === 'CONFLICTS_WITH' ? '冲突' : '协同';
        return '<div class="path-line"><b>' + esc(nodeName(r.from_id)) + ' × ' + esc(nodeName(r.to_id)) + '</b> · ' + kind + ' · <span class="src">' + esc(propText(r)) + ' ' + esc(r.source || '') + '</span></div>';
      }).join('') + '</div></details></section>';

    html += '<div class="notes"><b>说明</b>：上述“匹配度”是按图谱边数计算的规则参考分，不是临床疗效评分；' +
      '推荐只覆盖图谱中能解释的关系。增强版在规范筛选的 30 种成分基础上，补充了 15 种原料（45 种成分）、10 条证据来源、11 款市售产品、3 条配伍规则及成分间直接协同/冲突关系；' +
      '新增证据来自本地原料库/产品资料与 AAD、DermNet、Cochrane、PubMed（详见卡片中的“参考资料”）。' +
      '图谱数据源：<code>s3_graph_data.js</code>（' + nodes.length + ' 节点 / ' + rels.length + ' 关系）。</div>';

    resultsBody.innerHTML = html;
    window.__S4_STATE = {
      p: p, actives: actives, supports: supports, supportAvail: supportAvail,
      supportBad: supportBad, preservatives: preservatives,
      availableActives: availableActives, rec: rec, caution: caution, bad: bad,
      compatChecked: compatChecked, triggered: triggered
    };
    if (typeof window.S4_UPDATE === 'function') window.S4_UPDATE();
  }

  function applyPreset(name) {
    const setRadio = (field, value) => {
      const el = formEl.querySelector('input[name="' + field + '"][value="' + value + '"]');
      if (el) { el.checked = true; }
    };
    if (name === 'oily') {
      setRadio('skin', 'SKIN-01'); setRadio('acne', 'ACNE-01'); setRadio('severity', 'SEV-01');
      setRadio('sensitivity', 'SENS-03'); setRadio('form', 'FORM-01');
      formEl.querySelectorAll('input[name="goal"]').forEach(el => { el.checked = el.value === 'GOAL-01' || el.value === 'GOAL-02'; });
      formEl.querySelectorAll('input[name="pop"], input[name="current"]').forEach(el => { el.checked = false; });
      renderResults();
    }
  }

  formEl.addEventListener('change', renderResults);
  formEl.addEventListener('submit', function (e) { e.preventDefault(); renderResults(); });
  const resetBtn = document.getElementById('reset-btn');
  if (resetBtn) resetBtn.addEventListener('click', function () { formEl.reset(); renderResults(); });
  document.querySelectorAll('.btn-preset').forEach(btn => {
    btn.addEventListener('click', function () { applyPreset(btn.getAttribute('data-preset')); });
  });

  renderResults();
})();
