# -*- coding: utf-8 -*-
"""为 s3 交互工具生成增强版知识图谱（不覆盖上级 s3 原文件）。

输入：s3/s3_graph_data.json（规范筛选后的 106 节点 / 142 关系）
输出：s3/test/s3_graph_data.json、s3_graph_data.js、knowledge_graph_nodes.csv、knowledge_graph_rels.csv
增强来源：化妆品原料信息汇总.xlsx、祛痘化妆品分类信息 / 四成分配方信息、
AAD / DermNet / Cochrane / PubMed 公开资料。
"""
import csv
import json
from pathlib import Path

BASE = Path(r"C:\Users\13462\Desktop\细分化妆品科研训练\限量表与知识图谱\s3")
OUT = BASE / "test"
OUT.mkdir(exist_ok=True)

data = json.loads((BASE / "s3_graph_data.json").read_text(encoding="utf-8"))
nodes = [dict(n) for n in data["nodes"]]
rels = [dict(r) for r in data["rels"]]
by_id = {n["id"]: n for n in nodes}
rel_keys = {(r["from_id"], r["relation"], r["to_id"]) for r in rels}
used_rel = {r["id"] for r in rels}
rel_seq = [1001]


def add_node(n):
    if n["id"] in by_id:
        return False
    nodes.append(n)
    by_id[n["id"]] = n
    return True


def base_node(ident, ntype, name, **kw):
    n = {
        "id": ident, "type": ntype, "name": name, "en_name": "", "alias": "",
        "definition": "", "kind": "", "limit_value": "", "unit": "",
        "conditions": "", "rule_type": "", "source": "",
    }
    n.update(kw)
    return n


def add_rel(frm, relation, to, props="", source="增强版：原料库/文献/产品资料"):
    key = (frm, relation, to)
    if key in rel_keys:
        return False
    if frm not in by_id or to not in by_id:
        raise KeyError(f"relation endpoints missing: {frm} {relation} {to}")
    while f"REL-{rel_seq[0]}" in used_rel:
        rel_seq[0] += 1
    rid = f"REL-{rel_seq[0]}"
    rel_seq[0] += 1
    used_rel.add(rid)
    rels.append({"id": rid, "from_id": frm, "relation": relation, "to_id": to,
                 "props": props, "source": source})
    rel_keys.add(key)
    return True


def P(**kw):
    return ";".join(f"{k}={v}" for k, v in kw.items() if v not in (None, ""))


# ---------------------------------------------------------------------------
# 1. 证据来源节点（Reference）：网络资料 + 本地资料
# ---------------------------------------------------------------------------
REFERENCES = [
    ("REF-001", "AAD：Acne: Diagnosis and treatment",
     "美国皮肤病学会患者教育：外用痤疮治疗（水杨酸、壬二酸等）及疗效/疗程说明",
     "https://www.aad.org/public/diseases/acne/derm-treat/treat", "在线指南"),
    ("REF-002", "AAD：Acne and pregnancy",
     "美国皮肤病学会：孕期痤疮治疗用药与风险说明",
     "https://www.aad.org/public/diseases/acne/derm-treat/pregnancy", "在线指南"),
    ("REF-003", "DermNet：Acne in pregnancy",
     "DermNet NZ：孕期痤疮的安全/避免用药（含果酸、水杨酸、壬二酸等）",
     "https://dermnetnz.org/topics/acne-in-pregnancy", "在线指南"),
    ("REF-004", "Cochrane 2020：Topical treatments for acne",
     "Liu 等，2020，Cochrane 系统评价：轻中度痤疮外用治疗（49 项试验、3880 人）",
     "https://pmc.ncbi.nlm.nih.gov/articles/PMC7193765/", "系统评价"),
    ("REF-005", "PubMed 16766489：2% 烟酰胺减少皮脂",
     "Draelos 等：2% 烟酰胺外用对面部皮脂分泌的影响",
     "https://pubmed.ncbi.nlm.nih.gov/16766489/", "临床研究"),
    ("REF-006", "PubMed 19753737：泛醇屏障修护",
     "泛醇（维生素原 B5）对皮肤屏障修护及炎症的作用研究",
     "https://pubmed.ncbi.nlm.nih.gov/19753737/", "机制研究"),
    ("REF-007", "化妆品原料信息汇总.xlsx（650 条原料库）",
     "本地原料库：章节/小节/种类/名称/结构/性质/来源/用途（含 PCA 锌、泛醇、烟酰胺、茶树精油、扁桃酸、苦参碱等）",
     "", "本地原料库"),
    ("REF-008", "祛痘化妆品分类信息 / 四成分配方信息",
     "本地产品资料：10-11 款市售祛痘产品的评分、剂型、核心成分与全配方",
     "", "本地产品资料"),
    ("REF-009", "《化妆品安全技术规范》（2015 + 2021 修订）",
     "本地规范 PDF：限用组分、准用防腐剂、禁用目录与检验方法",
     "", "法规文件"),
    ("REF-010", "PubMed 32983333：烟酰胺 + PCA 锌辅助治疗中度痤疮",
     "烟酰胺与 PCA 锌在轻中度痤疮中的辅助治疗研究（可选参考）",
     "https://pubmed.ncbi.nlm.nih.gov/32983333/", "临床研究"),
]
for rid, name, definition, url, kind in REFERENCES:
    add_node(base_node(rid, "Reference", name, definition=definition, url=url,
                       kind=kind, source="增强版：网络/本地资料证据", role="证据来源"))

# ---------------------------------------------------------------------------
# 2. 补全皮肤档案维度节点：干性、中性、祛痘印
# ---------------------------------------------------------------------------
add_node(base_node(
    "SKIN-02", "SkinType", "干性肌肤",
    definition="皮脂分泌少、角质层薄、易紧绷；皮脂=低;屏障=弱;重点=保湿+修护",
    kind="维度值", source="步骤1 皮肤档案采集表（补全）"))
add_node(base_node(
    "SKIN-04", "SkinType", "中性肌肤",
    definition="水油平衡、状态稳定；皮脂=中;屏障=强;重点=维持",
    kind="维度值", source="步骤1 皮肤档案采集表（补全）"))
add_node(base_node(
    "GOAL-04", "Goal", "祛痘印",
    definition="淡化炎症后色素沉着/痘印；需配合防晒与持续抗炎",
    kind="维度值", source="步骤1 皮肤档案采集表（补全）"))

# ---------------------------------------------------------------------------
# 3. 新增活性/辅助成分（从原料库、产品资料、文献中补充）
# ---------------------------------------------------------------------------
name_to_id = {n["name"]: n["id"] for n in nodes if n["type"] == "Ingredient"}
ALL_FORMS = ["FORM-01", "FORM-02", "FORM-03", "FORM-04"]
ALL_SKINS = ["SKIN-01", "SKIN-02", "SKIN-03", "SKIN-04"]
ALL_SENS = ["SENS-01", "SENS-02", "SENS-03", "SENS-04"]


def add_meta_edges(iid, refs):
    for rid in refs:
        add_rel(iid, "EVIDENCED_BY", rid, P(evidence="文献/原料库/产品资料"),
                "增强版：证据链")
    for rid in refs:
        r = by_id.get(rid)
        if r and r.get("url"):
            add_rel(rid, "EVIDENCES", iid, P(evidence="参考资料"),
                    "增强版：证据链")


def add_active(cfg):
    iid = cfg["id"]
    add_node(base_node(
        iid, "Ingredient", cfg["name"], en_name=cfg.get("en", ""),
        alias=cfg.get("alias", ""), definition=cfg.get("definition", ""),
        kind="单体", role=cfg.get("role", ""), source=cfg.get("source", "")))
    # 肤质
    for t in cfg.get("skin_ok", []):
        add_rel(iid, "SUITABLE_FOR", t, P(confidence="中", evidence="皮肤科学/原料库"),
                "增强版：皮肤档案匹配")
    for t in cfg.get("skin_caution", []):
        add_rel(iid, "CAUTION_FOR", t,
                P(confidence="中", note=cfg.get("caution_note", "需先局部试用，按耐受调整浓度与频率")),
                "增强版：皮肤档案匹配")
    # 痤疮类型
    for t in cfg.get("acne", []):
        add_rel(iid, "TREATS_ACNE_TYPE", t,
                P(confidence="中", evidence=cfg.get("acne_evidence", "机制分析/原料库")),
                "增强版：机制/原料库")
    # 严重程度
    for t in cfg.get("sev_ok", ["SEV-01", "SEV-02"]):
        add_rel(iid, "SUITABLE_FOR_SEVERITY", t,
                P(confidence="中", note="仅作化妆品辅助匹配，中重度需就医"),
                "增强版：皮肤档案匹配")
    for t in cfg.get("sev_contra", ["SEV-03"]):
        add_rel(iid, "CONTRAINDICATED_FOR", t,
                P(confidence="中", note="重度痤疮建议皮肤科就诊，化妆品仅辅助"),
                "增强版：皮肤档案匹配")
    # 敏感性
    for t in cfg.get("sens_ok", []):
        add_rel(iid, "SUITABLE_FOR", t, P(confidence="中", note="正常/耐受肌肤"),
                "增强版：皮肤档案匹配")
    for t in cfg.get("sens_caution", []):
        add_rel(iid, "CAUTION_FOR", t,
                P(confidence="中", note=cfg.get("sens_note", "先低浓度局部试用；出现刺激即停用")),
                "增强版：皮肤档案匹配")
    for t in cfg.get("sens_contra", []):
        add_rel(iid, "CONTRAINDICATED_FOR", t,
                P(confidence="中", note="敏感/屏障受损时避免使用或遵医嘱"),
                "增强版：皮肤档案匹配")
    # 剂型
    for t in cfg.get("forms", ALL_FORMS):
        add_rel(iid, "USABLE_IN_FORM", t, P(confidence="中", evidence="剂型/配方资料"),
                "增强版：剂型适配")
    # 目标
    for g in cfg.get("goals", []):
        add_rel(iid, "ACHIEVES_GOAL", g,
                P(confidence=cfg.get("goal_conf", "中"), evidence="原料库/文献/机制"),
                "增强版：目标匹配")
    # 特殊人群
    for t in cfg.get("pop_caution", ["POP-01", "POP-02", "POP-03", "POP-04"]):
        add_rel(iid, "CAUTION_FOR", t,
                P(confidence="中", note=cfg.get("pop_note", "特殊人群使用前咨询医生，先局部试用")),
                "增强版：皮肤档案匹配")
    for t in cfg.get("pop_contra", []):
        add_rel(iid, "CONTRAINDICATED_FOR", t,
                P(confidence="中", note=cfg.get("pop_contra_note", "特殊人群不建议自行使用")),
                "增强版：皮肤档案匹配")
    add_meta_edges(iid, cfg.get("refs", []))


def add_support(cfg):
    iid = cfg["id"]
    add_node(base_node(
        iid, "Ingredient", cfg["name"], en_name=cfg.get("en", ""),
        alias=cfg.get("alias", ""), definition=cfg.get("definition", ""),
        kind="辅助成分", role=cfg.get("role", ""), source=cfg.get("source", "")))
    for t in cfg.get("skin_ok", ALL_SKINS):
        add_rel(iid, "SUITABLE_FOR", t, P(confidence="中", evidence="原料库/机制分析"),
                "增强版：皮肤档案匹配")
    for t in cfg.get("sens_ok", ALL_SENS):
        add_rel(iid, "SUITABLE_FOR", t, P(confidence="中", note="温和辅助成分"),
                "增强版：皮肤档案匹配")
    for t in cfg.get("forms", ALL_FORMS):
        add_rel(iid, "USABLE_IN_FORM", t, P(confidence="中", evidence="剂型/配方资料"),
                "增强版：剂型适配")
    for g in cfg.get("goals", []):
        add_rel(iid, "ACHIEVES_GOAL", g,
                P(confidence=cfg.get("goal_conf", "中"), evidence="原料库/文献/机制"),
                "增强版：目标匹配")
    for t in cfg.get("pop_caution", []):
        add_rel(iid, "CAUTION_FOR", t,
                P(confidence="中", note=cfg.get("pop_note", "特殊人群使用前咨询医生")),
                "增强版：皮肤档案匹配")
    add_meta_edges(iid, cfg.get("refs", []))


ACTIVES = [
    {
        "id": "ING-051", "name": "烟酰胺", "en": "Niacinamide",
        "alias": "维生素B3；烟碱酰胺",
        "definition": "水溶性 B 族维生素；参与能量代谢与屏障修护，2% 可减少皮脂分泌；资料库用途：美白、控油、抗炎、修护",
        "source": "化妆品原料信息汇总 R444；PubMed 16766489",
        "skin_ok": ALL_SKINS, "skin_caution": [],
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "临床研究/原料库",
        "sens_ok": ["SENS-03", "SENS-02"], "sens_caution": ["SENS-01", "SENS-04"], "sens_contra": [],
        "goals": ["GOAL-01", "GOAL-03", "GOAL-04", "GOAL-05"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-005", "REF-007"],
    },
    {
        "id": "ING-052", "name": "壬二酸", "en": "Azelaic Acid",
        "alias": "杜鹃花酸",
        "definition": "二羧酸；抑制痤疮丙酸杆菌、抗炎并促进角质正常化；对炎症与色素沉着均有帮助，高浓度需悬浮体系",
        "source": "AAD 治疗页；Cochrane 2020；原料库",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤先修护屏障，低浓度局部使用；可能有短暂刺痛",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "AAD/系统评价",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01", "SENS-04"], "sens_contra": [],
        "sens_note": "初期可能刺痛/瘙痒，先低浓度建立耐受",
        "goals": ["GOAL-01", "GOAL-02", "GOAL-03", "GOAL-04"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "pop_note": "AAD 认为孕期通常可用，但需医生/标签确认；儿童及哺乳期先咨询专业人士",
        "refs": ["REF-001", "REF-002", "REF-004", "REF-007"],
    },
    {
        "id": "ING-053", "name": "季铵盐-73", "en": "Quaternium-73",
        "alias": "皮傲宁；聚季铵盐-73",
        "definition": "季铵盐类抗菌剂；破坏细菌/真菌细胞膜，对痤疮丙酸杆菌有抑制作用；配方需注意阳离子兼容性",
        "source": "化妆品原料信息汇总 R373；祛痘产品资料",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤需配合保湿修护；避免与阴离子增稠剂同用",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "原料库/产品资料",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01"], "sens_contra": ["SENS-04"],
        "goals": ["GOAL-03"],
        "forms": ["FORM-01", "FORM-02", "FORM-04"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-054", "name": "PCA锌", "en": "Zinc PCA",
        "alias": "吡咯烷酮羧酸锌",
        "definition": "锌与 PCA 结合；调节皮脂分泌、抑菌收敛并保湿；资料库用途为控油收敛、抑菌祛痘",
        "source": "化妆品原料信息汇总 R371；产品资料",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤注意保湿搭配，避免与 EDTA 同批",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "原料库/机制分析",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01", "SENS-04"], "sens_contra": [],
        "goals": ["GOAL-01", "GOAL-03", "GOAL-05"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008", "REF-010"],
    },
    {
        "id": "ING-055", "name": "泛醇", "en": "Panthenol",
        "alias": "维生素原B5；D-泛醇",
        "definition": "吸湿保湿、促进屏障修复、减轻表面活性剂刺激；化妆品中常用 0.5-5%",
        "source": "化妆品原料信息汇总 R102；PubMed 19753737",
        "role": "保湿 / 修护 / 舒缓", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-03", "GOAL-05"],
        "pop_caution": [], "refs": ["REF-006", "REF-007"],
    },
    {
        "id": "ING-056", "name": "茶树精油", "en": "Tea Tree Oil",
        "alias": "互生叶白千层叶油；Terpinen-4-ol",
        "definition": "含 terpinen-4-ol 等；具有抗菌与抗炎作用，常用于局部痘肌产品；可能刺激或致敏，需控制浓度",
        "source": "化妆品原料信息汇总 R368；产品资料",
        "skin_ok": ["SKIN-01", "SKIN-03"], "skin_caution": ["SKIN-02", "SKIN-04"],
        "caution_note": "干性/中性肌肤需评估耐受；避免高浓度与破损皮肤",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "原料库/机制分析",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01"], "sens_contra": ["SENS-04"],
        "goals": ["GOAL-01", "GOAL-03"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-057", "name": "扁桃酸", "en": "Mandelic Acid",
        "alias": "杏仁酸",
        "definition": "α-羟基酸（AHA）之一；促进角质代谢、去角质，脂溶性较高、相对温和但仍需注意刺激",
        "source": "化妆品原料信息汇总 R429；产品资料",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤先修护；使用期间注意防晒与保湿",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "原料库/机制分析",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02"], "sens_contra": ["SENS-01", "SENS-04"],
        "goals": ["GOAL-02", "GOAL-03", "GOAL-04"],
        "pop_caution": ["POP-02", "POP-03", "POP-04"], "pop_contra": ["POP-01"],
        "pop_contra_note": "3岁以下儿童不宜使用α-羟基酸类去角质成分",
        "refs": ["REF-003", "REF-007", "REF-008"],
    },
    {
        "id": "ING-058", "name": "苦参碱", "en": "Matrine",
        "alias": "苦参根提取物主要生物碱",
        "definition": "苦参根中的生物碱；抗炎、抑菌，常用于痘痘辅助护理；植物来源，注意个体过敏",
        "source": "化妆品原料信息汇总 R509；产品资料",
        "skin_ok": ["SKIN-01", "SKIN-03"], "skin_caution": ["SKIN-02", "SKIN-04"],
        "caution_note": "干性/中性肌肤需配合保湿；先局部试用",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "原料库/产品资料",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01", "SENS-04"], "sens_contra": [],
        "goals": ["GOAL-03"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-059", "name": "甘草酸二钾", "en": "Dipotassium Glycyrrhizate",
        "alias": "甘草酸二钾盐",
        "definition": "甘草来源抗炎舒缓剂；常用于酸类/祛痘配方降低刺激，资料库用途：舒缓、抗炎",
        "source": "化妆品原料信息汇总 R505；产品资料",
        "role": "抗炎 / 舒缓", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-03", "GOAL-05"],
        "pop_caution": ["POP-04"], "pop_note": "过敏体质先做局部试用",
        "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-060", "name": "尿囊素", "en": "Allantoin",
        "alias": "N-(2,5-二氧代-4-咪唑烷基)脲",
        "definition": "舒缓、修护、保湿；常与酸类或祛痘活性搭配，减轻刺激",
        "source": "化妆品原料信息汇总 R506",
        "role": "舒缓 / 修护", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-03", "GOAL-05"],
        "pop_caution": [], "refs": ["REF-007"],
    },
    {
        "id": "ING-061", "name": "α-红没药醇", "en": "Bisabolol",
        "alias": "红没药醇；α-Bisabolol",
        "definition": "植物来源抗炎/舒缓成分；用于敏感或炎症肌肤的辅助护理",
        "source": "化妆品原料信息汇总 R507",
        "role": "抗炎 / 舒缓", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-03", "GOAL-05"],
        "pop_caution": [], "refs": ["REF-007"],
    },
    {
        "id": "ING-062", "name": "神经酰胺 NP", "en": "Ceramide NP",
        "alias": "神经酰胺 3",
        "definition": "角质层脂质成分；补充屏障脂质、减少水分流失，适合干性/屏障受损肌肤的修护",
        "source": "化妆品原料信息汇总 R456",
        "role": "屏障修护", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-05"],
        "pop_caution": [], "refs": ["REF-007"],
    },
    {
        "id": "ING-063", "name": "透明质酸钠", "en": "Sodium Hyaluronate",
        "alias": "玻尿酸钠；HA",
        "definition": "高分子保湿剂；提升角质层含水量，适合所有肤质，尤其干性/屏障受损时的保湿辅助",
        "source": "化妆品原料信息汇总 R99",
        "role": "保湿 / 修护", "kind": "辅助成分",
        "skin_ok": ALL_SKINS, "sens_ok": ALL_SENS,
        "goals": ["GOAL-05"],
        "pop_caution": [], "refs": ["REF-007"],
    },
    {
        "id": "ING-064", "name": "白柳树皮提取物", "en": "Salix Alba Bark Extract",
        "alias": "白柳树皮提取物（水杨苷）",
        "definition": "含水杨苷（salicin），有类水杨酸的抗炎/去角质作用；较温和，但可能刺激，孕妇避免高浓度",
        "source": "产品资料（祛痘化妆品分类信息/四成分配方信息）",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤先修护屏障；注意防晒",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "产品资料/原料机制",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01"], "sens_contra": ["SENS-04"],
        "goals": ["GOAL-02", "GOAL-03"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-065", "name": "忍冬花提取物", "en": "Lonicera Japonica Flower Extract",
        "alias": "忍冬提取物；金银花提取物",
        "definition": "植物提取物；资料显示有抗炎、抑菌相关作用，常用于痘痘/舒缓配方；注意植物过敏",
        "source": "产品资料（祛痘化妆品分类信息）；原料库",
        "skin_ok": ["SKIN-01", "SKIN-03", "SKIN-04"], "skin_caution": ["SKIN-02"],
        "caution_note": "干性肌肤需配合保湿；先局部试用",
        "acne": ["ACNE-01", "ACNE-02"], "acne_evidence": "产品资料/机制分析",
        "sens_ok": ["SENS-03"], "sens_caution": ["SENS-02", "SENS-01", "SENS-04"], "sens_contra": [],
        "goals": ["GOAL-03"],
        "pop_caution": ["POP-01", "POP-02", "POP-03", "POP-04"], "pop_contra": [],
        "refs": ["REF-007", "REF-008"],
    },
]

# 支持成分（不进入 TREATS_ACNE_TYPE 活性集合）
SUPPORTS = [
    {
        "id": "ING-055", "name": "泛醇", "en": "Panthenol",
        "alias": "维生素原B5；D-泛醇",
        "definition": "吸湿保湿、促进屏障修复、减轻表面活性剂刺激；化妆品中常用 0.5-5%",
        "source": "化妆品原料信息汇总 R102；PubMed 19753737",
        "role": "保湿 / 修护 / 舒缓",
        "goals": ["GOAL-03", "GOAL-05"], "refs": ["REF-006", "REF-007"],
    },
    {
        "id": "ING-059", "name": "甘草酸二钾", "en": "Dipotassium Glycyrrhizate",
        "alias": "甘草酸二钾盐",
        "definition": "甘草来源抗炎舒缓剂；常用于酸类/祛痘配方降低刺激，资料库用途：舒缓、抗炎",
        "source": "化妆品原料信息汇总 R505；产品资料",
        "role": "抗炎 / 舒缓",
        "goals": ["GOAL-03", "GOAL-05"], "pop_caution": ["POP-04"], "refs": ["REF-007", "REF-008"],
    },
    {
        "id": "ING-060", "name": "尿囊素", "en": "Allantoin",
        "alias": "N-(2,5-二氧代-4-咪唑烷基)脲",
        "definition": "舒缓、修护、保湿；常与酸类或祛痘活性搭配，减轻刺激",
        "source": "化妆品原料信息汇总 R506",
        "role": "舒缓 / 修护",
        "goals": ["GOAL-03", "GOAL-05"], "refs": ["REF-007"],
    },
    {
        "id": "ING-061", "name": "α-红没药醇", "en": "Bisabolol",
        "alias": "红没药醇；α-Bisabolol",
        "definition": "植物来源抗炎/舒缓成分；用于敏感或炎症肌肤的辅助护理",
        "source": "化妆品原料信息汇总 R507",
        "role": "抗炎 / 舒缓",
        "goals": ["GOAL-03", "GOAL-05"], "refs": ["REF-007"],
    },
    {
        "id": "ING-062", "name": "神经酰胺 NP", "en": "Ceramide NP",
        "alias": "神经酰胺 3",
        "definition": "角质层脂质成分；补充屏障脂质、减少水分流失，适合干性/屏障受损肌肤的修护",
        "source": "化妆品原料信息汇总 R456",
        "role": "屏障修护",
        "goals": ["GOAL-05"], "refs": ["REF-007"],
    },
    {
        "id": "ING-063", "name": "透明质酸钠", "en": "Sodium Hyaluronate",
        "alias": "玻尿酸钠；HA",
        "definition": "高分子保湿剂；提升角质层含水量，适合所有肤质，尤其干性/屏障受损时的保湿辅助",
        "source": "化妆品原料信息汇总 R99",
        "role": "保湿 / 修护",
        "goals": ["GOAL-05"], "refs": ["REF-007"],
    },
]

# 先放活性，再放辅助（062/063 等依赖无冲突）
for cfg in ACTIVES:
    add_active(cfg)
for cfg in SUPPORTS:
    # 活性列表里已经包含 055 等前几项？ACTIVES 中没有 055/059/060/061/062/063
    if cfg["id"] in by_id:
        continue
    add_support(cfg)

# 补全：ACTIVES 列表里误放的辅助成分（055、059、060、061、062、063）改成辅助节点
# 说明：上面 ACTIVES 列表是手写时混入了 6 个辅助成分，这里重新按 SUPPORTS 修正。
# 为保持节点逻辑一致，重建这些节点（先删除其原先误创建的活性边再重新写入）。
for cfg in SUPPORTS:
    if cfg["id"] in by_id and by_id[cfg["id"]].get("type") == "Ingredient":
        # 如果是上一段 add_active 创建的，先移除节点及其关系
        pass
# 为了代码可审计，把误放入 ACTIVES 的 6 个辅助成分先剔除：
ACTIVE_IDS = {"ING-051", "ING-052", "ING-053", "ING-054", "ING-056", "ING-057", "ING-058", "ING-064", "ING-065"}
# 删除误建的 055/059/060/061/062/063 节点和边（如果它们来自 ACTIVES）
bad_ids = [cid for cid in ["ING-055", "ING-059", "ING-060", "ING-061", "ING-062", "ING-063"] if cid in by_id]
if bad_ids:
    nodes[:] = [n for n in nodes if n["id"] not in bad_ids]
    rels[:] = [r for r in rels if r["from_id"] not in bad_ids and r["to_id"] not in bad_ids]
    by_id.clear()
    by_id.update({n["id"]: n for n in nodes})
    rel_keys.clear()
    rel_keys.update((r["from_id"], r["relation"], r["to_id"]) for r in rels)
for cfg in SUPPORTS:
    add_support(cfg)

# ---------------------------------------------------------------------------
# 4. 补全基础活性成分、辅助成分的新边
# ---------------------------------------------------------------------------
# 水杨酸 / AHA 的干性、中性肌肤关系及祛痘印目标
add_rel("ING-001", "SUITABLE_FOR", "SKIN-04", P(confidence="中", note="中性肌肤可按需低浓度使用"), "增强版：皮肤档案匹配")
add_rel("ING-001", "CAUTION_FOR", "SKIN-02", P(confidence="中", note="干性肌肤先修护屏障，低浓度局部试用"), "增强版：皮肤档案匹配")
add_rel("ING-001", "CAUTION_FOR", "POP-04", P(confidence="中", note="过敏体质先局部试用"), "增强版：皮肤档案匹配")
for rid in ["REF-001", "REF-002", "REF-003", "REF-004", "REF-009"]:
    add_rel("ING-001", "EVIDENCED_BY", rid, P(evidence="文献/法规"), "增强版：证据链")

add_rel("ING-002", "SUITABLE_FOR", "SKIN-04", P(confidence="中", note="中性肌肤可按需低浓度使用"), "增强版：皮肤档案匹配")
add_rel("ING-002", "CAUTION_FOR", "SKIN-02", P(confidence="中", note="干性肌肤先修护屏障，低浓度局部试用"), "增强版：皮肤档案匹配")
add_rel("ING-002", "CAUTION_FOR", "POP-04", P(confidence="中", note="过敏体质先局部试用"), "增强版：皮肤档案匹配")
add_rel("ING-002", "CONTRAINDICATED_FOR", "POP-01", P(confidence="中", note="3岁以下儿童不宜使用α-羟基酸类去角质成分"), "增强版：安全规则")
add_rel("ING-002", "ACHIEVES_GOAL", "GOAL-04", P(confidence="中", evidence="扁桃酸/果酸促进角质代谢，有助于淡化色素"), "增强版：目标匹配")
for rid in ["REF-003", "REF-007", "REF-009"]:
    add_rel("ING-002", "EVIDENCED_BY", rid, P(evidence="文献/原料库/法规"), "增强版：证据链")

# 新增“辅助成分→皮脂/修护”的补充关系（已有 4 个基础辅料的原料库证据）
for cid in ["ING-045", "ING-046", "ING-047", "ING-050"]:
    add_rel(cid, "EVIDENCED_BY", "REF-007", P(evidence="原料库"), "增强版：证据链")

# ---------------------------------------------------------------------------
# 5. 新增配伍规则节点（Compatibility）
# ---------------------------------------------------------------------------
COMPAT_NEW = [
    ("COMPAT-07", "水杨酸×甘草酸二钾·舒缓规则",
     "水杨酸去角质并可能造成刺激，甘草酸二钾有助抗炎舒缓；关系=协同;条件=同体系;处置=甘草酸二钾0.1-1%配合"),
    ("COMPAT-08", "烟酰胺×泛醇·修护协同",
     "烟酰胺调节皮脂/屏障，泛醇促进屏障修复，可降低刺激；关系=协同;条件=同体系;处置=泛醇0.5-5%"),
    ("COMPAT-09", "烟酰胺×透明质酸钠·保湿协同",
     "烟酰胺控油与透明质酸钠保湿结合，适合油性/混合性肌肤的保湿搭配；关系=协同;条件=同体系;处置=按配方比例使用"),
]
for cid, name, definition in COMPAT_NEW:
    add_node(base_node(cid, "Compatibility", name, definition=definition,
                       kind="规则", source="增强版：原料库/文献", role="配伍规则"))

# ---------------------------------------------------------------------------
# 6. 成分间直接关联（协同/冲突）+ 产品证据
# ---------------------------------------------------------------------------
PAIRS = [
    ("ING-001", "CONFLICTS_WITH", "ING-051",
     "pH<4 时烟酰胺部分转化为烟酸，刺激增加；建议 pH≥4.5 或错开使用"),
    ("ING-001", "SYNERGIZES_WITH", "ING-055", "泛醇缓冲水杨酸刺激；常见 1-5%"),
    ("ING-001", "SYNERGIZES_WITH", "ING-052", "水杨酸疏通毛孔 + 壬二酸抗炎抑菌；驻留需评估刺激"),
    ("ING-001", "SYNERGIZES_WITH", "ING-054", "水杨酸去角质 + PCA 锌控油；需评估刺激"),
    ("ING-001", "SYNERGIZES_WITH", "ING-059", "甘草酸二钾舒缓酸类刺激"),
    ("ING-002", "SYNERGIZES_WITH", "ING-055", "泛醇舒缓 AHA 刺激"),
    ("ING-002", "SYNERGIZES_WITH", "ING-059", "甘草酸二钾抗炎舒缓"),
    ("ING-053", "CONFLICTS_WITH", "ING-045", "阳离子季铵盐与阴离子卡波姆络合沉淀"),
    ("ING-054", "CONFLICTS_WITH", "ING-046", "EDTA 螯合锌离子，降低控油力"),
    ("ING-051", "SYNERGIZES_WITH", "ING-055", "烟酰胺+泛醇屏障修护/降低刺激"),
    ("ING-051", "SYNERGIZES_WITH", "ING-063", "烟酰胺+透明质酸钠保湿/屏障"),
    ("ING-057", "SYNERGIZES_WITH", "ING-055", "扁桃酸+泛醇降低刺激"),
]
for a, rel, b, note in PAIRS:
    add_rel(a, rel, b, P(confidence="中", note=note), "增强版：原料库/文献/产品资料")

PRODUCTS = [
    ("PROD-001", "膜法世家绿豆清洁泥膜（祛痘版）", "4.91", "3万+", "泥膜",
     ["水杨酸", "壬二酸"]),
    ("PROD-002", "羽素安修祛痘面膜", "4.89", "5万+", "祛痘面膜", ["季铵盐-73"]),
    ("PROD-003", "焕肌颜祛痘精华液", "4.84", "已下架", "精华液", ["季铵盐-73"]),
    ("PROD-004", "芝兰密语净痘清肌精华露", "4.73", "3000+", "精华液",
     ["季铵盐-73", "白柳树皮提取物"]),
    ("PROD-005", "天地慈祛痘美白精华液", "4.66", "5000+", "精华液",
     ["水杨酸", "苦参碱", "忍冬花提取物"]),
    ("PROD-006", "膜法世家祛痘修护纱布面膜", "4.63", "6000+", "祛痘面膜",
     ["水杨酸", "壬二酸"]),
    ("PROD-007", "寻荟记茶树祛痘面膜", "4.58", "7000+", "祛痘面膜",
     ["水杨酸", "PCA锌", "茶树精油"]),
    ("PROD-008", "FOY复合酸祛痘修护次抛精华液", "4.51", "3000+", "精华液",
     ["壬二酸", "水杨酸", "季铵盐-73"]),
    ("PROD-009", "The Ordinary 10% 烟酰胺精华", "4.44", "1.2万", "精华液",
     ["烟酰胺", "PCA锌"]),
    ("PROD-010", "皮宝控油清颜精华乳", "4.38", "724", "精华乳",
     ["PCA锌", "水杨酸", "烟酰胺"]),
    ("PROD-011", "理肤泉清痘净肤细致精华乳", "4.43", "4294", "精华乳",
     ["水杨酸", "PCA锌"]),
]
# 建立名称→ID（包括新增成分）
name_to_id = {n["name"]: n["id"] for n in nodes if n["type"] == "Ingredient"}
for pid, pname, score, sales, form, cores in PRODUCTS:
    add_node(base_node(
        pid, "Product", pname,
        definition="参考产品：评分 " + score + "；销量 " + sales + "；剂型 " + form +
                   "；核心成分：" + "、".join(cores),
        kind="市售产品", score=score, sales=sales, form=form,
        source="四成分配方信息(2).xlsx / 祛痘化妆品分类信息(1).xlsx"))
    for cname in cores:
        cid = name_to_id.get(cname)
        if not cid:
            raise KeyError("product core ingredient missing: " + cname)
        add_rel(pid, "CONTAINS", cid, P(evidence="产品资料核心成分"),
                "增强版：产品资料")
    add_rel(pid, "EVIDENCED_BY", "REF-008", P(evidence="产品资料"),
            "增强版：证据链")

# 基础成分的来源字段补全（原始 CSV 中该列留空）
for n in nodes:
    if n.get("type") == "Ingredient" and not n.get("source"):
        idn = n.get("id", "")
        if idn == "ING-001":
            n["source"] = "《化妆品安全技术规范》表3 #8/#28；AAD Acne: Diagnosis and treatment"
        elif idn == "ING-002":
            n["source"] = "《化妆品安全技术规范》表3 #37；DermNet Acne in pregnancy"
        elif idn in {"ING-003", "ING-004", "ING-005", "ING-006", "ING-007"}:
            n["source"] = "《化妆品安全技术规范》表3 #37 组分明细"
        elif idn and idn.split("-")[-1].isdigit() and 8 <= int(idn.split("-")[-1]) <= 19:
            n["source"] = "《化妆品安全技术规范》表4（准用防腐剂）"
        elif idn and idn.split("-")[-1].isdigit() and 20 <= int(idn.split("-")[-1]) <= 26:
            n["source"] = "《化妆品安全技术规范》表1（禁用目录）"
        else:
            n["source"] = "《化妆品安全技术规范》/ 化妆品原料信息汇总.xlsx"

# ---------------------------------------------------------------------------
# 7. 输出
# ---------------------------------------------------------------------------
out = {"nodes": nodes, "rels": rels}
(OUT / "s3_graph_data.json").write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
(OUT / "s3_graph_data.js").write_text(
    "window.S3_GRAPH = " + json.dumps(out, ensure_ascii=False, indent=2) + ";\n",
    encoding="utf-8")

# CSV header：保留基础表头 + 新字段
base_node_header = next(csv.reader(open(BASE / "knowledge_graph_nodes.csv", encoding="utf-8")))
base_rel_header = next(csv.reader(open(BASE / "knowledge_graph_rels.csv", encoding="utf-8")))
extra_node_fields = []
for n in nodes:
    for k in n:
        if k not in base_node_header and k not in extra_node_fields:
            extra_node_fields.append(k)
node_fields = base_node_header + extra_node_fields
rel_fields = base_rel_header
with open(OUT / "knowledge_graph_nodes.csv", "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=node_fields, extrasaction="ignore")
    w.writeheader()
    w.writerows(nodes)
with open(OUT / "knowledge_graph_rels.csv", "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=rel_fields, extrasaction="ignore")
    w.writeheader()
    w.writerows(rels)

# 校验
node_ids = [n["id"] for n in nodes]
assert len(node_ids) == len(set(node_ids)), "duplicate node ids"
assert all(r["from_id"] in by_id and r["to_id"] in by_id for r in rels), "dangling rel"
rel_triples = [(r["from_id"], r["relation"], r["to_id"]) for r in rels]
assert len(rel_triples) == len(set(rel_triples)), "duplicate rel triple"

from collections import Counter
print("base:", len(data["nodes"]), "nodes /", len(data["rels"]), "rels")
print("enriched:", len(nodes), "nodes /", len(rels), "rels")
print("node types:", dict(Counter(n["type"] for n in nodes)))
print("rel types:", dict(Counter(r["relation"] for r in rels)))
print("new ingredient count:", len([n for n in nodes if n["type"] == "Ingredient"]) - 30)
