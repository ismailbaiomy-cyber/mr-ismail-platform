#!/usr/bin/env python3
"""اختبار استرجاع فعلي لنسخة احتياطية: يفك الضغط، ينشئ سكيما مؤقتة
restore_test بنفس هيكل الجداول، يحمّل الصفوف من CSV، ويقارن الأعداد.
لا يلمس بيانات المنصة الحقيقية، وينظّف السكيما المؤقتة في الآخر.

    SUPABASE_PROJECT_REF=... MANAGEMENT_PAT=... python3 restore_check.py <zip>
"""
import csv, json, os, sys, tempfile, urllib.request, zipfile

TABLES = ["edu_profiles", "edu_classes", "edu_class_students", "edu_lessons", "edu_attendance",
          "edu_events", "edu_exams", "edu_questions", "edu_attempts", "edu_answers",
          "edu_materials", "edu_messages", "edu_dm_threads", "edu_dm_messages"]


def sql(ref, pat, query):
    body = json.dumps({"query": query}).encode()
    req = urllib.request.Request("https://api.supabase.com/v1/projects/%s/database/query" % ref,
                                 data=body, headers={"Authorization": "Bearer " + pat,
                                                     "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read() or b"null")


def lit(v):
    if v is None or v == "":
        return "null"
    return "'" + str(v).replace("'", "''") + "'"


def main():
    zip_path = sys.argv[1]
    ref = os.environ["SUPABASE_PROJECT_REF"]
    pat = os.environ["MANAGEMENT_PAT"]
    work = tempfile.mkdtemp()
    with zipfile.ZipFile(zip_path) as z:
        z.extractall(work)
    root = os.path.join(work, os.listdir(work)[0])
    manifest = json.load(open(os.path.join(root, "manifest.json"), encoding="utf-8"))

    report = {"schema": "restore_test", "tables": {}}
    sql(ref, pat, "drop schema if exists restore_test cascade; create schema restore_test;")
    for t in TABLES:
        meta = manifest["tables"].get(t, {})
        if meta.get("missing"):
            report["tables"][t] = "غير موجود في المشروع"
            continue
        sql(ref, pat, "create table restore_test.%s (like public.%s including defaults);" % (t, t))
        rows = list(csv.DictReader(open(os.path.join(root, meta["file"]), encoding="utf-8")))
        if rows:
            cols = list(rows[0].keys())
            values = ["(" + ", ".join(lit(r[c]) for c in cols) + ")" for r in rows]
            for i in range(0, len(values), 200):
                sql(ref, pat, "insert into restore_test.%s (%s) values %s;" %
                    (t, ", ".join(cols), ", ".join(values[i:i + 200])))
        got = sql(ref, pat, "select count(*)::int as n from restore_test.%s;" % t)[0]["n"]
        report["tables"][t] = {"expected": meta.get("rows"), "restored": got, "ok": got == meta.get("rows")}

    ok = all((v.get("ok") if isinstance(v, dict) else True) for v in report["tables"].values())
    report["all_ok"] = ok
    sql(ref, pat, "drop schema restore_test cascade;")
    report["cleaned"] = True
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
