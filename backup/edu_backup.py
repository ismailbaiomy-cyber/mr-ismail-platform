#!/usr/bin/env python3
"""نسخة احتياطية منطقية لمنصة مستر إسماعيل بيومي.

تصدير كل جداول edu_* إلى CSV + manifest فيه عدد الصفوف وبصمة كل ملف،
ثم ضغطهم في ملف zip واحد جاهز للرفع على Google Drive.

الاستخدام:
    SUPABASE_URL=https://xxx.supabase.co SERVICE_ROLE_KEY=... python3 edu_backup.py [مجلد_الإخراج]

المفتاح لا يُكتب في الكود ولا في الملفات الناتجة.
"""
import csv, hashlib, json, os, sys, time, urllib.request, urllib.error, zipfile

TABLES = [
    ("edu_profiles", "id"),
    ("edu_classes", "id"),
    ("edu_class_students", "class_id"),
    ("edu_lessons", "id"),
    ("edu_attendance", "lesson_id"),
    ("edu_events", "id"),
    ("edu_exams", "id"),
    ("edu_questions", "id"),
    ("edu_attempts", "id"),
    ("edu_answers", "attempt_id"),
    ("edu_materials", "id"),
    ("edu_messages", "id"),
    ("edu_dm_threads", "id"),
    ("edu_dm_messages", "id"),
]
PAGE = 1000


def fetch_all(base, key, table, order_col):
    rows, offset = [], 0
    while True:
        url = "%s/rest/v1/%s?select=*&order=%s.asc&limit=%d&offset=%d" % (base, table, order_col, PAGE, offset)
        req = urllib.request.Request(url, headers={"apikey": key, "Authorization": "Bearer " + key})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                chunk = json.loads(r.read() or b"[]")
        except urllib.error.HTTPError as e:
            body = e.read().decode()[:200]
            if e.code == 404:
                return None  # table not in this project
            raise SystemExit("فشل قراءة %s: %s %s" % (table, e.code, body))
        rows.extend(chunk)
        if len(chunk) < PAGE:
            return rows
        offset += PAGE


def write_csv(path, rows):
    cols = []
    for r in rows:
        for k in r:
            if k not in cols:
                cols.append(k)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in rows:
            w.writerow({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()})
    return cols


def main():
    base = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SERVICE_ROLE_KEY", "")
    if not base or not key:
        raise SystemExit("لازم SUPABASE_URL و SERVICE_ROLE_KEY")
    out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/edu-backup"
    stamp = time.strftime("%Y-%m-%d-%H%M")
    work = os.path.join(out, "edu-backup-" + stamp)
    os.makedirs(work, exist_ok=True)

    manifest = {"created_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "project": base, "tables": {}}
    for table, order_col in TABLES:
        rows = fetch_all(base, key, table, order_col)
        if rows is None:
            manifest["tables"][table] = {"missing": True}
            continue
        path = os.path.join(work, table + ".csv")
        cols = write_csv(path, rows)
        with open(path, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        manifest["tables"][table] = {"rows": len(rows), "columns": cols, "sha256": digest, "file": table + ".csv"}

    # حسابات الدخول: البريد والمعرّف فقط (كلمات المرور مش قابلة للتصدير)
    try:
        req = urllib.request.Request(base + "/auth/v1/admin/users?per_page=1000",
                                     headers={"apikey": key, "Authorization": "Bearer " + key})
        with urllib.request.urlopen(req, timeout=60) as r:
            users = json.loads(r.read()).get("users", [])
        accounts = [{"id": u.get("id"), "email": u.get("email"), "created_at": u.get("created_at"),
                     "full_name": (u.get("user_metadata") or {}).get("full_name")} for u in users]
        with open(os.path.join(work, "auth_users.json"), "w", encoding="utf-8") as f:
            json.dump(accounts, f, ensure_ascii=False, indent=2)
        manifest["auth_users"] = len(accounts)
    except Exception as e:  # لا نفشل النسخة كلها بسبب قائمة الحسابات
        manifest["auth_users_error"] = str(e)[:200]

    with open(os.path.join(work, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    zip_path = work + ".zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        for name in sorted(os.listdir(work)):
            z.write(os.path.join(work, name), "edu-backup-" + stamp + "/" + name)
    total = sum(v.get("rows", 0) for v in manifest["tables"].values())
    print(json.dumps({"zip": zip_path, "rows": total,
                      "tables": {k: v.get("rows", "missing") for k, v in manifest["tables"].items()}},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
