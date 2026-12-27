import json,subprocess,secrets,string,sys
REF='olgcniasmprnxgiwmxve'; BASE=f"https://{REF}.supabase.co"
ANON=open('/home/sandbox/.secrets/anon').read().strip()
def req(method,path,body=None,token=None,extra=None):
    url=BASE+path
    h=["-H","apikey: "+ANON,"-H","Content-Type: application/json","-H","Prefer: return=representation"]
    if token: h+=["-H","Authorization: Bearer "+token]
    if extra: h+=extra
    cmd=["curl","-sS","--max-time","40","-X",method,url]+h
    if body is not None: cmd+=["-d",json.dumps(body)]
    p=subprocess.run(cmd,capture_output=True,text=True)
    try: d=json.loads(p.stdout) if p.stdout.strip() else None
    except Exception: d=p.stdout
    return d
def login(email,pw):
    d=req("POST","/auth/v1/token?grant_type=password",{"email":email,"password":pw})
    return d.get('access_token') if isinstance(d,dict) else None, d
def rpc(name,args,token):
    return req("POST",f"/rest/v1/rpc/{name}",args,token)

tpw=open('/home/sandbox/.secrets/teacher_pw').read().strip()
tok,d=login("ismailbaiomy@gmail.com",tpw)
print("1) teacher password login:", "OK" if tok else f"FAIL {str(d)[:200]}")
prof=req("GET","/rest/v1/edu_profiles?select=id,role,full_name,email",None,tok)
print("2) teacher profile:", prof)

cls=rpc("edu_create_class",{"p_name":"سادس 1 - إنجليزي","p_grade":"السادس الابتدائي","p_subject":"English","p_group":"مجموعة أ"},tok)
print("3) create class:", cls if not isinstance(cls,list) else cls)
cid=cls[0]['id'] if isinstance(cls,list) else cls.get('id')
code=cls[0]['join_code'] if isinstance(cls,list) else cls.get('join_code')

studs=rpc("edu_add_students",{"p_class_id":cid,"p_students":[{"name":"أحمد محمد","phone":"01000000001"},{"name":"سارة علي"}]},tok)
print("4) add students:", json.dumps(studs,ensure_ascii=False)[:600])
s1=studs[0]

lsn=rpc("edu_create_lesson",{"p_class_id":cid,"p_title":"Grammar: Present Perfect","p_kind":"live","p_starts_at":"2026-12-28T18:00:00+02:00","p_duration_min":60},tok)
print("5) create lesson:", json.dumps(lsn,ensure_ascii=False)[:400])

stok,dd=login(s1['email'],s1['password'])
print("6) student login:", "OK" if stok else f"FAIL {str(dd)[:200]}")
print("7) student sees own profile:", req("GET","/rest/v1/edu_profiles?select=id,role,full_name,login_code",None,stok))
print("8) student sees classes:", req("GET","/rest/v1/edu_classes?select=id,name,join_code",None,stok))
print("9) student sees lessons:", req("GET","/rest/v1/edu_lessons?select=id,title,starts_at,join_code",None,stok))
print("10) student tries to create class (must fail):", req("POST","/rest/v1/edu_classes",{"teacher_id":"00000000-0000-0000-0000-000000000000","name":"hack","join_code":"HACK1"},stok))
print("11) student tries to change own role (must stay student):", req("PATCH",f"/rest/v1/edu_profiles?id=eq.{(req('GET','/rest/v1/edu_profiles?select=id',None,stok)[0]['id'])}",{"role":"teacher"},stok))
print("12) student tries another student's profile (must be empty):", req("GET","/rest/v1/edu_profiles?select=id,full_name",None,stok))
print("13) student tries to read all classes of teacher (must be only own):", req("GET","/rest/v1/edu_classes?select=name",None,stok))
json.dump({"class_id":cid,"join_code":code,"student":s1},open('/home/sandbox/.secrets/test_state.json','w'))
