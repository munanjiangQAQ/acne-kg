/* 专家推理机：前向链式推理 + 冲突消解 + 解释链
 * 输入：皮肤档案 / 候选状态（window.__S4_STATE）+ 当前所选活性 ID 数组
 * 输出：命中规则、每条的结论与图谱依据、被冲突消解压制的规则、推理轮次
 */
(function () {
  'use strict';

  var G = window.S3_GRAPH || { nodes: [], rels: [] };
  var byId = new Map(G.nodes.map(function (n) { return [n.id, n]; }));

  function name(id) { var n = byId.get(id); return n ? n.name : id; }
  function propText(r) {
    if (!r || !r.props) return '';
    return String(r.props).split(/[;；]/).map(function (s) { return s.trim(); }).filter(Boolean).join('；');
  }
  function relDescriptor(r) {
    return {
      kind: 'rel', id: r.id,
      from: name(r.from_id), to: name(r.to_id),
      relation: r.relation,
      props: propText(r), source: r.source || '',
      text: '[' + r.id + '] ' + name(r.from_id) + ' —' + r.relation + '→ ' + name(r.to_id) +
        (propText(r) ? ' · ' + propText(r) : '')
    };
  }

  function makeCtx(state, selectedIds) {
    var p = state.p || {};
    var activeById = new Map((state.actives || []).map(function (a) { return [a.ing.id, a]; }));
    var activeIds = new Set(activeById.keys());
    var selected = (selectedIds || []).filter(function (id) { return activeById.has(id); })
      .map(function (id) { return activeById.get(id); });
    var selectedSet = new Set((selectedIds || []));
    var facts = new Set();

    ['skin', 'acne', 'severity', 'sensitivity', 'form'].forEach(function (k) {
      if (p[k]) facts.add('profile:' + k + '=' + p[k]);
    });
    (p.goals || []).forEach(function (g) { facts.add('goal:' + g); });
    (p.populations || []).forEach(function (x) { facts.add('pop:' + x); });
    (selectedIds || []).forEach(function (id) { facts.add('selected:' + id); });
    (state.rec || []).forEach(function (a) { facts.add('status:recommended:' + a.ing.id); });
    (state.caution || []).forEach(function (a) { facts.add('status:caution:' + a.ing.id); });
    (state.bad || []).forEach(function (a) { facts.add('status:avoid:' + a.ing.id); });

    function filterRels(opts) {
      opts = opts || {};
      return G.rels.filter(function (r) {
        if (opts.from && r.from_id !== opts.from) return false;
        if (opts.fromSet && !opts.fromSet.has(r.from_id)) return false;
        if (opts.to && r.to_id !== opts.to) return false;
        if (opts.relation && r.relation !== opts.relation) return false;
        return true;
      });
    }

    var ctx = {
      p: p, state: state, G: G, facts: facts,
      actives: state.actives || [], activeById: activeById,
      activeIds: activeIds, selectedActives: selected, selectedIds: selectedIds || [],
      name: name, propText: propText,
      hasSelected: function (id) { return selectedSet.has(id); },
      edgesFromActive: function (relation, to) {
        return filterRels({ fromSet: activeIds, relation: relation, to: to });
      },
      edgesSelected: function (relation, to) {
        var sel = new Set(selected.map(function (a) { return a.ing.id; }));
        return filterRels({ fromSet: sel, relation: relation, to: to });
      },
      edgesFrom: function (id) { return filterRels({ from: id }); },
      edgeBetween: function (a, b, relation) {
        return G.rels.filter(function (r) {
          return r.relation === relation &&
            ((r.from_id === a && r.to_id === b) || (r.from_id === b && r.to_id === a));
        });
      }
    };
    return ctx;
  }

  function normalizeEvidence(raw) {
    var list = Array.isArray(raw) ? raw : (raw == null ? [] : [raw]);
    var out = [], seen = {};
    list.forEach(function (item) {
      var e = null;
      if (!item) return;
      if (typeof item === 'string') e = { kind: 'note', text: item };
      else if (item.id && item.from_id && item.relation && item.to_id) e = relDescriptor(item);
      else if (item.text) e = { kind: 'note', text: String(item.text) };
      if (!e) return;
      var key = e.kind === 'rel' ? ('r:' + e.id) : ('n:' + e.text);
      if (seen[key]) return;
      seen[key] = true; out.push(e);
    });
    return out;
  }

  function run(state, selectedIds) {
    if (!state) return { generatedAt: new Date().toISOString(), iterations: 0, fired: [], effective: [], suppressed: [], facts: [] };
    var ctx = makeCtx(state, selectedIds);
    var rules = window.EXPERT_RULES || [];
    var fired = [], firedIds = {};
    var iterations = 0;

    // 前向链式推理：最多 5 轮，新事实会触发后续规则
    for (var pass = 0; pass < 5; pass++) {
      var newly = 0;
      rules.forEach(function (rule) {
        if (firedIds[rule.id]) return;
        var ok = false;
        try { ok = !!rule.test(ctx); } catch (e) { ok = false; }
        if (!ok) return;
        var conclusion = (typeof rule.then === 'function') ? rule.then(ctx) : rule.then;
        var factsAdded = (typeof rule.addFacts === 'function') ? rule.addFacts(ctx) : (rule.addFacts || []);
        var ev = [];
        try { ev = normalizeEvidence(typeof rule.evidence === 'function' ? rule.evidence(ctx) : rule.evidence); } catch (e) { ev = []; }
        var item = {
          rule: rule, id: rule.id, name: rule.name, category: rule.category || '',
          priority: rule.priority || 0, confidence: rule.confidence || 0,
          when: rule.when || '', then: conclusion || '', level: rule.level || 'info',
          evidence: ev, factAdded: factsAdded.slice ? factsAdded.slice() : [],
          iteration: pass + 1, suppressed: false, suppressedBy: null,
          effect: rule.effect || null
        };
        fired.push(item); firedIds[rule.id] = true; newly++;
        (factsAdded || []).forEach(function (f) { ctx.facts.add(f); });
      });
      if (!newly) break;
      iterations = pass + 1;
    }

    // 冲突消解：同一 effect.group 中 polarity 相反时，优先级高者胜，其次置信度高者
    var sorted = fired.slice().sort(function (a, b) {
      return (b.priority - a.priority) || (b.confidence - a.confidence) || (a.id < b.id ? -1 : 1);
    });
    var winnerByGroup = {};
    sorted.forEach(function (f) {
      if (!f.effect || !f.effect.group) return;
      var group = f.effect.group;
      var win = winnerByGroup[group];
      if (!win) { winnerByGroup[group] = f; return; }
      if (win.effect.polarity === f.effect.polarity) return;
      f.suppressed = true;
      f.suppressedBy = win.id;
      if (!win.suppressedByList) win.suppressedByList = [];
      win.suppressedByList.push(f.id);
    });
    var effective = fired.filter(function (f) { return !f.suppressed; });
    var suppressed = fired.filter(function (f) { return f.suppressed; });

    return {
      generatedAt: new Date().toISOString(),
      iterations: iterations,
      fired: fired, effective: effective, suppressed: suppressed,
      facts: Array.from(ctx.facts)
    };
  }

  window.EXPERT_ENGINE = { run: run, name: name, relDescriptor: relDescriptor };
})();
