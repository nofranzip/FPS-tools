import numpy as np, json, sys
f = sys.argv[1]; out = sys.argv[2]
V=[];groups=[];cur=None
for line in open(f):
    if line.startswith('v '): V.append([float(t) for t in line.split()[1:4]])
    elif line.startswith('g '): cur={'name':line.split()[1],'f':[]}; groups.append(cur)
    elif line.startswith('f '): cur['f'].append([int(t.split('/')[0])-1 for t in line.split()[1:]])
V=np.array(V)
z0=V[:,2].min(); H=V[:,2].max()-z0; S=1.7/H
def T(p): p=np.asarray(p,float); return np.stack([p[...,0], p[...,2]-z0, -p[...,1]],-1)*S  # a coords three: y arriba, frente +z
seen={}
for g in groups:
    vs=sorted(set(j for fc in g['f'] for j in fc)); c=V[vs].mean(0); side='' if abs(c[0])<.05 else ('L' if c[0]>0 else 'R')
    g['side']=side; g['cent']=T(c)
def cen(name, side=''):
    for g in groups:
        if g['name']==name and g['side']==side: return g['cent']
J={}
J['hips']=np.array([0,T([0,0,3.55])[1],0]); J['spine']=T([0,0,3.78]); J['chest']=T([0,0,4.3]); J['neck']=T([0,0,5.05]); J['head']=T([0,0,5.5])
for s in 'LR':
    J['uarm_'+s]=cen('Shoulder_joint',s); J['farm_'+s]=cen('Elbow_joint',s); J['hand_'+s]=cen('Wrist_joint',s)
    J['thigh_'+s]=cen('Hip_joint',s); J['shin_'+s]=cen('Knee_joint',s); J['foot_'+s]=cen('Ankle_joint',s)
    sh=J['uarm_'+s].copy(); J['clav_'+s]=np.array([sh[0]*.25, sh[1], sh[2]])
for k in J: J[k]=np.array(J[k],float); J[k][2]=0.0 if k not in () else J[k][2]
PAR={'hips':None,'spine':'hips','chest':'spine','neck':'chest','head':'neck'}
for s in 'LR':
    PAR.update({'clav_'+s:'chest','uarm_'+s:'clav_'+s,'farm_'+s:'uarm_'+s,'hand_'+s:'farm_'+s,'thigh_'+s:'hips','shin_'+s:'thigh_'+s,'foot_'+s:'shin_'+s})
CHILD={'hips':'spine','spine':'chest','chest':'neck','neck':'head'}
for s in 'LR': CHILD.update({'clav_'+s:'uarm_'+s,'uarm_'+s:'farm_'+s,'farm_'+s:'hand_'+s,'thigh_'+s:'shin_'+s,'shin_'+s:'foot_'+s})
# eje "ideal" de cada hueso en reposo (brazos y piernas rectos hacia abajo)
AX={}
for n in J:
    if n in ('hips','spine','chest','neck','head'): AX[n]=np.array([0,1,0.])
    elif n.startswith('clav'): AX[n]=np.array([1. if n.endswith('L') else -1.,0,0])
    elif n.startswith('foot'): AX[n]=np.array([0,0,1.])
    else: AX[n]=np.array([0,-1.,0])
def rot_to(a,b):  # matriz que lleva a->b
    a=a/np.linalg.norm(a); b=b/np.linalg.norm(b); v=np.cross(a,b); c=np.dot(a,b)
    if np.linalg.norm(v)<1e-9: return np.eye(3)
    vx=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+vx+vx@vx*(1/(1+c))
# dirección real y largo
LEN={}; R={}
for n in J:
    ch=CHILD.get(n)
    if ch: d=J[ch]-J[n]
    elif n=='head': d=np.array([0, T([0,0,6.43])[1]-J[n][1], 0])
    elif n.startswith('hand'): s=n[-1]; d=cen('Hand',s)-J[n]; d=d*1.0
    elif n.startswith('foot'): d=np.array([0,0,0.12])
    LEN[n]=float(np.linalg.norm(d)) if n!='hand_L' and n!='hand_R' else float(np.linalg.norm(d))*2
    R[n]=rot_to(d, AX[n]) if not n.startswith('foot') and not n.startswith('clav') and n not in ('hips','spine','chest','neck','head') else np.eye(3)
# posiciones "enderezadas": cada hueso cuelga de su padre a lo largo del eje ideal
W={}
def straight(n):
    if n in W: return W[n]
    p=PAR[n]
    if p is None: W[n]=J[n]; return W[n]
    pw=straight(p)
    if p.startswith(('uarm','farm','thigh','shin')): W[n]=pw+AX[p]*LEN[p]
    else: W[n]=pw+(J[n]-J[p])
    return W[n]
for n in J: straight(n)
GB={'Pelvis':'hips','Abdomen':'spine','Chest':'chest','Neck':'neck','Head':'head','Ear':'head','Shoulder_joint':'uarm','Upper_arm':'uarm','Elbow_joint':'farm','Forearm':'farm','Wrist_joint':'hand','Hand':'hand','Finger':'hand','Thumb':'hand','Hip_joint':'thigh','Thigh':'thigh','Knee_joint':'shin','Calf':'shin','Ankle_joint':'foot','Foot':'foot'}
parts=[]; fcount={'L':0,'R':0}
for g in groups:
    b=GB[g['name']]; 
    if b in ('uarm','farm','hand','thigh','shin','foot'): b=b+'_'+g['side']
    vs=sorted(set(j for fc in g['f'] for j in fc)); mp={v:i for i,v in enumerate(vs)}
    P=T(V[vs]); Pl=(P-J[b])@R[b].T  # coordenadas locales del hueso
    tris=[]
    for fc in g['f']:
        for k in range(1,len(fc)-1): tris+= [mp[fc[0]],mp[fc[k]],mp[fc[k+1]]]
    tr=np.array(tris).reshape(-1,3); c0=Pl.mean(0); A=Pl[tr[:,0]]-c0; B=Pl[tr[:,1]]-c0; C=Pl[tr[:,2]]-c0; vol=np.einsum('ij,ij->i',A,np.cross(B,C)).sum()
    if vol<0: tr=tr[:,[0,2,1]]; tris=tr.ravel().tolist()
    part={'bone':b,'name':g['name'],'p':[round(float(x),4) for x in Pl.ravel()],'i':tris}
    if g['name'] in ('Finger','Thumb'):
        s=g['side']
        if g['name']=='Thumb': part['finger']=0
        else: fcount[s]+=1; part['finger']=fcount[s]
        # raíz del dedo: el extremo más cercano a la muñeca (y local más alto)
        top=Pl[:,1].max(); bot=Pl[:,1].min(); part['root']=[round(float(Pl[:,0].mean()),4), round(float(top),4), round(float(Pl[:,2].mean()),4)]; part['flen']=round(float(top-bot),4)
    parts.append(part)
bones={n:{'parent':PAR[n],'pos':[round(float(x),4) for x in (W[n]-(W[PAR[n]] if PAR[n] else 0))],'ax':AX[n].tolist(),'len':round(LEN[n],4)} for n in J}
json.dump({'bones':bones,'parts':parts},open(out,'w'),separators=(',',':'))
print('ok', len(parts), sum(len(p['i'])//3 for p in parts), {n:bones[n]['pos'] for n in ['hips','uarm_L','farm_L','hand_L','thigh_L','foot_L']})
