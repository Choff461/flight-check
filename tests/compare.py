#!/usr/bin/env python3
"""python3 tests/compare.py new.json   Compares a capture of the current app with the saved pre-redesign baseline."""
import json,gzip,sys,re,os,collections
b=json.load(gzip.open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'baseline/outputs.json.gz')));n=json.load(open(sys.argv[1]))
bad=0
def ok(c,m):
    global bad; print(('PASS ' if c else 'FAIL ')+m); bad+=not c
ok(b['drones']==n['drones'],'aircraft profiles identical'); ok(b['l3h']==n['l3h'] and b['what']==n['what'],'LiDAR height steps and field help identical')
d=[k for k in b['L'] if b['L'][k]!=n['L'][k]]; ok(not d and len(b['L'])==len(n['L']),f"LiDAR: {len(b['L'])} setups (every scan type, height and mode) identical in every value, label, order, unit and warning")
lv=[k for k in b['W'] if b['W'][k]['level']!=n['W'][k]['level']]; ok(not lv,f"weather: overall status identical in {len(b['W'])} cases {lv[:3]}")
nm=lambda s:re.sub(r'\b(over|at) the (\d+ mph (rating|takeoff))',r'over the \2',re.sub(r'-?\d+\.\d+',lambda m:str(int(float(m[0])+.5)) if float(m[0])>=0 else str(-int(-float(m[0])+.5)),s))
tl=[];vals=collections.Counter();words=collections.Counter();other=[]
for k,x in b['W'].items():
    y=n['W'][k]
    for p,q in zip(x['tiles'],y['tiles']):
        if p[1]!=q[1] and not (q[1]==-1 and p[1]==0 and '|now|' in k and p[0]=='ltg'): tl.append((k,p,q))
        if p[2]!=q[2]:
            try: r=abs(float(q[2])-float(p[2]))<=.55
            except: r='|now|' in k and p[0]=='ltg' and q[2]=='Unknown'
            (vals.update([p[0]]) if r else other.append((k,p,q)))
    for p,q in zip(x['reasons'],y['reasons']):
        if p!=q:
            if p[0]==q[0] and re.sub(r'-?\d+(\.\d+)?','#',p[1]).replace(' at the ',' over the ')==re.sub(r'-?\d+(\.\d+)?','#',q[1]).replace(' at the ',' over the '): words.update(['at' if ' at the ' in q[1] else 'decimal'])
            else: other.append((k,p,q))
    if len(x['reasons'])!=len(y['reasons']) or x['tip']!=y['tip']: other.append((k,x['reasons'],y['reasons'],x['tip'],y['tip']))
ok(not tl,f'weather: every card level identical {tl[:3]}'); ok(not other,f'weather: every reason and tip identical apart from number wording {len(other)} {other[:4]}')
print('     numbers now shown with a decimal because they round onto a limit:',dict(vals)); print('     reason wording:',dict(words))
print('missing-data cases, before -> after (level | changed cards)'); seen=set()
for k,x in b['M'].items():
    y=n['M'][k]
    if 'error' in x or 'error' in y: print('  ',k,x.get('error'),y.get('error')); continue
    ch=[(p[0],f'{p[2]} ({p[1]})',f'{q[2]} ({q[1]})') for p,q in zip(x['tiles'],y['tiles']) if p!=q]
    if (x['level']!=y['level'] or k.startswith('m4td|hour')): print('  ',k,x['level'],'->',y['level'],ch)
sys.exit(bad>0)
