/* 专家规则库：IF（图谱/皮肤档案事实）→ THEN（结论 + 依据）
 * 每条规则带 priority（越大越优先）与 confidence（0-1）。
 * test(ctx) 是 IF 条件的程序化版本；when 是对应的可读 IF 文本；
 * evidence(ctx) 返回图谱关系对象或说明字符串，用于展示「依据是哪条图谱关系」。
 */
(function () {
  'use strict';

  window.EXPERT_RULES = [
    {
      id: 'R-001', name: '油性肌肤：控油与毛孔疏通优先', category: '肤质匹配',
      priority: 70, confidence: 0.90,
      when: '肤质 = 油性肌肤',
      test: function (ctx) { return ctx.p.skin === 'SKIN-01'; },
      then: '油性肌肤优先考虑控油与毛孔疏通方向（水杨酸、壬二酸、PCA 锌等），并搭配舒缓修护。',
      evidence: function (ctx) { return ctx.edgesFromActive('SUITABLE_FOR', 'SKIN-01'); }
    },
    {
      id: 'R-002', name: '干性肌肤：屏障修护优先，慎用高浓度酸类', category: '肤质匹配',
      priority: 75, confidence: 0.85,
      when: '肤质 = 干性肌肤',
      test: function (ctx) { return ctx.p.skin === 'SKIN-02'; },
      then: '干性肌肤优先屏障修护与保湿润泽；酸类活性先低浓度局部试用，可搭配泛醇、神经酰胺、透明质酸钠。',
      evidence: function (ctx) {
        var a = ctx.edgesFromActive('CAUTION_FOR', 'SKIN-02');
        var b = ctx.edgesFromActive('SUITABLE_FOR', 'SKIN-02');
        return a.concat(b);
      }
    },
    {
      id: 'R-003', name: '混合性肌肤：分区护理、控油与保湿兼顾', category: '肤质匹配',
      priority: 60, confidence: 0.82,
      when: '肤质 = 混合性肌肤',
      test: function (ctx) { return ctx.p.skin === 'SKIN-03'; },
      then: '混合性肌肤采用分区护理思路：T 区控油疏通，两颊偏干区侧重保湿修护，避免全脸强刺激。',
      evidence: function (ctx) { return ctx.edgesFromActive('SUITABLE_FOR', 'SKIN-03'); }
    },
    {
      id: 'R-004', name: '粉刺/闭口型：角质剥脱与疏通毛孔优先', category: '痤疮类型',
      priority: 80, confidence: 0.88,
      when: '痤疮类型 = 粉刺/闭口型',
      test: function (ctx) { return ctx.p.acne === 'ACNE-01'; },
      then: '粉刺/闭口型以角质剥脱、疏通毛孔为核心（水杨酸、AHA、扁桃酸），并配合控油与修护。',
      effect: { group: 'strategy:active_start', polarity: 'pro' },
      addFacts: ['intent:active_start'],
      evidence: function (ctx) { return ctx.edgesFromActive('TREATS_ACNE_TYPE', 'ACNE-01'); }
    },
    {
      id: 'R-005', name: '炎性红肿型：抗炎与抑菌优先', category: '痤疮类型',
      priority: 80, confidence: 0.88,
      when: '痤疮类型 = 炎性红肿型',
      test: function (ctx) { return ctx.p.acne === 'ACNE-02'; },
      then: '炎性红肿型优先抗炎、抑菌方向（壬二酸、季铵盐-73、茶树精油等），避免高刺激剥脱叠加。',
      effect: { group: 'strategy:active_start', polarity: 'pro' },
      addFacts: ['intent:active_start'],
      evidence: function (ctx) { return ctx.edgesFromActive('TREATS_ACNE_TYPE', 'ACNE-02'); }
    },
    {
      id: 'R-006', name: '轻度痤疮：低浓度起步，单/双活性即可', category: '严重程度',
      priority: 55, confidence: 0.86,
      when: '严重程度 = 轻度',
      test: function (ctx) { return ctx.p.severity === 'SEV-01'; },
      then: '轻度痤疮可从低浓度、单一活性开始；见效通常需要坚持 4–8 周，不建议一开始叠加多种高刺激活性。',
      evidence: function (ctx) { return ctx.edgesFromActive('SUITABLE_FOR_SEVERITY', 'SEV-01'); }
    },
    {
      id: 'R-007', name: '中度痤疮：精简活性并评估就医', category: '严重程度',
      priority: 75, confidence: 0.86,
      when: '严重程度 = 中度',
      test: function (ctx) { return ctx.p.severity === 'SEV-02'; },
      then: '中度痤疮建议精简活性（最多 2 个）、从低浓度起步并观察耐受；皮损较多或炎症明显时建议就医评估。',
      evidence: function (ctx) { return ctx.edgesFromActive('SUITABLE_FOR_SEVERITY', 'SEV-02'); }
    },
    {
      id: 'R-008', name: '重度痤疮：先就医，化妆品仅可辅助', category: '安全红线',
      priority: 100, confidence: 0.98,
      when: '严重程度 = 重度',
      test: function (ctx) { return ctx.p.severity === 'SEV-03'; },
      then: '重度结节/囊肿/大面积炎症建议优先皮肤科就诊；化妆品不是治疗，不应自行叠加或长期使用高浓度活性。',
      level: 'danger',
      effect: { group: 'strategy:active_start', polarity: 'con' },
      addFacts: ['risk:active_start', 'safety:refer_doctor'],
      evidence: function (ctx) { return ctx.edgesFromActive('CONTRAINDICATED_FOR', 'SEV-03'); }
    },
    {
      id: 'R-009', name: '高度敏感/屏障受损：停用强刺激，先修护屏障', category: '敏感性',
      priority: 95, confidence: 0.93,
      when: '敏感性 = 高度敏感 或 屏障受损',
      test: function (ctx) { return ctx.p.sensitivity === 'SENS-01' || ctx.p.sensitivity === 'SENS-04'; },
      then: '高度敏感或屏障受损时避免酸类、强去角质与高浓度活性；先做屏障修护（泛醇、神经酰胺、透明质酸钠等），必要时就医。',
      level: 'warn',
      effect: { group: 'strategy:active_start', polarity: 'con' },
      addFacts: ['risk:active_start'],
      evidence: function (ctx) {
        return ctx.edgesFromActive('CONTRAINDICATED_FOR', ctx.p.sensitivity)
          .concat(ctx.edgesFromActive('CAUTION_FOR', ctx.p.sensitivity));
      }
    },
    {
      id: 'R-010', name: '轻度敏感：先低浓度局部试用', category: '敏感性',
      priority: 65, confidence: 0.84,
      when: '敏感性 = 轻度敏感',
      test: function (ctx) { return ctx.p.sensitivity === 'SENS-02'; },
      then: '轻度敏感先选低浓度、局部试用（耳后/前臂内侧）；出现持续刺痛、泛红或脱屑应停用并简化配方。',
      level: 'warn',
      evidence: function (ctx) { return ctx.edgesFromActive('CAUTION_FOR', 'SENS-02'); }
    },
    {
      id: 'R-011', name: '3 岁以下儿童：避免水杨酸与 AHA 类去角质', category: '特殊人群',
      priority: 96, confidence: 0.95,
      when: '限制人群包含 3 岁以下儿童',
      test: function (ctx) { return ctx.p.populations.indexOf('POP-01') >= 0; },
      then: '3 岁以下儿童不建议使用水杨酸及 α-羟基酸类去角质成分；如确需使用，应先咨询医生。',
      level: 'danger',
      effect: { group: 'strategy:active_start', polarity: 'con' },
      addFacts: ['risk:active_start'],
      evidence: function (ctx) { return ctx.edgesFromActive('CONTRAINDICATED_FOR', 'POP-01'); }
    },
    {
      id: 'R-012', name: '孕期：高浓度活性先咨询医生', category: '特殊人群',
      priority: 90, confidence: 0.90,
      when: '限制人群包含 孕期',
      test: function (ctx) { return ctx.p.populations.indexOf('POP-02') >= 0; },
      then: '孕期使用祛痘活性（尤其高浓度水杨酸、AHA 等）前先咨询医生；优先低浓度、局部、小面积，避免大面积长期使用。',
      level: 'warn',
      evidence: function (ctx) { return ctx.edgesFromActive('CAUTION_FOR', 'POP-02'); }
    },
    {
      id: 'R-013', name: '哺乳期：注意使用部位与局部试用', category: '特殊人群',
      priority: 82, confidence: 0.86,
      when: '限制人群包含 哺乳期',
      test: function (ctx) { return ctx.p.populations.indexOf('POP-03') >= 0; },
      then: '哺乳期使用前咨询医生；仅小面积局部使用，避开乳头与破损皮肤，接触婴儿前清洗双手。',
      level: 'warn',
      evidence: function (ctx) { return ctx.edgesFromActive('CAUTION_FOR', 'POP-03'); }
    },
    {
      id: 'R-014', name: '过敏史/过敏体质：先做局部耐受测试', category: '特殊人群',
      priority: 80, confidence: 0.88,
      when: '限制人群包含 过敏史/过敏体质',
      test: function (ctx) { return ctx.p.populations.indexOf('POP-04') >= 0; },
      then: '有过敏史或过敏体质时，使用前在耳后或前臂内侧做局部试用 24–48 小时；出现红肿瘙痒立即停用。',
      level: 'warn',
      evidence: function (ctx) { return ctx.edgesFromActive('CAUTION_FOR', 'POP-04'); }
    },
    {
      id: 'R-015', name: '所选活性必须满足法规限量与 pH/工艺条件', category: '合规与配方约束',
      priority: 88, confidence: 0.96,
      when: '至少选择了 1 个活性原料',
      test: function (ctx) { return ctx.selectedActives.length > 0 && ctx.edgesSelected('HAS_RULE').length > 0; },
      then: function (ctx) {
        var names = ctx.selectedActives.map(function (a) { return a.ing.name; }).join('、');
        return '当前所选活性（' + names + '）必须逐条满足《化妆品安全技术规范》限量、pH 与剂型条件；配方优化器已对候选浓度进行硬约束筛选，未赋值前不得视为合规配方。';
      },
      evidence: function (ctx) { return ctx.edgesSelected('HAS_RULE'); }
    },
    {
      id: 'R-016', name: '水杨酸 × 烟酰胺：注意 pH 与错开使用', category: '配伍冲突',
      priority: 87, confidence: 0.90,
      when: '当前配方同时选择了 水杨酸 与 烟酰胺',
      test: function (ctx) { return ctx.hasSelected('ING-001') && ctx.hasSelected('ING-051'); },
      then: '水杨酸与烟酰胺同用时，低 pH 条件下烟酰胺可能部分转化为烟酸并增加刺激；建议 pH≥4.5 或在配方中错开/分时使用（图谱边 CONFLICTS_WITH）。',
      level: 'warn',
      evidence: function (ctx) { return ctx.edgeBetween('ING-001', 'ING-051', 'CONFLICTS_WITH').concat(ctx.edgesFrom('COMPAT-01')); }
    },
    {
      id: 'R-017', name: '水杨酸 × 壬二酸：仅淋洗类可同用', category: '配伍冲突',
      priority: 89, confidence: 0.93,
      when: '当前同时选择了 水杨酸 与 壬二酸，且剂型不是淋洗类',
      test: function (ctx) {
        return ctx.hasSelected('ING-001') && ctx.hasSelected('ING-052') && ctx.p.form !== 'FORM-03';
      },
      then: '水杨酸与壬二酸仅在淋洗类产品中同用（COMPAT-05）；驻留类/面膜/乳霜不应同时使用，否则需重新设计剂型或拆分为两个产品。',
      level: 'danger',
      evidence: function (ctx) { return ctx.edgesFrom('COMPAT-05'); }
    },
    {
      id: 'R-018', name: '证据缺口：不能把没有图谱依据的目标当作“已证明”', category: '证据缺口',
      priority: 50, confidence: 0.90,
      when: '所选活性对当前目标缺少 ACHIEVES_GOAL 图谱边',
      test: function (ctx) {
        return ctx.selectedActives.some(function (a) {
          return (a.gaps || []).some(function (g) { return g.label === '目标'; });
        });
      },
      then: '至少一个所选活性对当前目标缺少 ACHIEVES_GOAL/CONTAINS 等图谱依据；该目标应标记为“证据缺口”，不得当作已证实功效宣传。',
      evidence: function (ctx) {
        var out = [];
        ctx.selectedActives.forEach(function (a) {
          (a.gaps || []).forEach(function (g) { if (g.label === '目标') out.push('证据缺口：' + g.text); });
        });
        return out;
      }
    },
    {
      id: 'R-019', name: '风险信号触发：活性叠加建议降级为单活性/暂停', category: '链式推理',
      priority: 92, confidence: 0.90,
      when: '已推出 risk:active_start（重/高度敏感/3岁以下等）',
      test: function (ctx) { return ctx.facts.has('risk:active_start'); },
      then: '因前序规则产生了“活性叠加风险”事实：本次建议不自行叠加多个活性，优先皮肤科评估或仅保留单一温和辅助成分；如已选活性，应仅保留 1 个并做局部耐受测试。',
      level: 'danger',
      evidence: function (ctx) { return ctx.edgesSelected('CONTRAINDICATED_FOR'); }
    }
  ];
})();
