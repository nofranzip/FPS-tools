# Genera la figura anime de FPSpaint: cuerpo continuo (una sola malla con piel y huesos),
# a partir de perfiles suaves (SDF + marching cubes). Uso: gen_anime.py salida.js
import numpy as np, json, sys, base64, time
from skimage.measure import marching_cubes
from scipy.interpolate import PchipInterpolator
import scipy.sparse as sp
import fast_simplification as fs
f32=np.float32
def smin(a,b,k):
    h=np.clip(.5+.5*(b-a)/k,0,1); return b*(1-h)+a*h-k*h*(1-h)
def ell(P,c,r):
    r=np.array(r,f32); q=(P-np.array(c,f32))/r; k0=np.sqrt((q*q).sum(-1)); k1=np.sqrt(((q/r)**2).sum(-1)); return k0*(k0-1)/np.maximum(k1,1e-6)
def rcone(P,a,b,r1,r2):
    a=np.array(a,f32); b=np.array(b,f32); ba=b-a; t=np.clip(((P-a)@ba)/(ba@ba),0,1); q=P-(a+t[...,None]*ba); return np.sqrt((q*q).sum(-1))-(r1+(r2-r1)*t)
class Loft:
    """tubo con perfil: filas (s, medio ancho, frente, atras, corrimiento) a lo largo de un eje"""
    def __init__(s,rows,n=2.0,ax=1,sg=1):
        R=np.array([list(r)+[0]*(5-len(r)) for r in rows],float); s.lo,s.hi=R[0,0],R[-1,0]; s.f=[PchipInterpolator(R[:,0],R[:,i]) for i in range(1,5)]; s.n=n; s.ax=ax; s.sg=sg
        s.tab=np.linspace(s.lo,s.hi,600); s.v=[g(s.tab) for g in s.f]
    def __call__(s,P):
        t=P[...,s.ax]*s.sg; u=P[...,0]; w=P[...,2] if s.ax==1 else P[...,1]
        tc=np.clip(t,s.lo,s.hi); W,F,B,O=[np.interp(tc,s.tab,v) for v in s.v]; w=w-O; D=np.where(w>0,F,B); W=np.maximum(W,1e-3); D=np.maximum(D,1e-3)
        a=np.abs(u)/W; b=np.abs(w)/D; k=(a**s.n+b**s.n)**(1/s.n); g=np.sqrt((a/W)**2+(b/D)**2)/np.maximum(k,1e-3)
        d=np.where(k>.05,(k-1)/np.maximum(g,1e-3),-np.minimum(W,D)); e=np.maximum(s.lo-t,t-s.hi)
        return np.where(e>0,np.sqrt(np.maximum(d,0)**2+e**2),d).astype(f32)
def rz(a): c,s=np.cos(a),np.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1.]])
def rx(a): c,s=np.cos(a),np.sin(a); return np.array([[1,0,0],[0,c,-s],[0,s,c]])

def build(sex):
    F=sex=='mujer'; g=1 if F else 1.16
    ua,fa,th,sh=(.250,.222,.395,.395) if F else (.272,.245,.415,.415); ank=.066
    hipY=ank+sh+th; sx=.149 if F else .180; hx=.083 if F else .086
    T0=hipY-.861  # corrimiento vertical del torso
    ty=lambda y:(y+T0) if F else (y-.861)*1.06+hipY
    B={}  # nombre: padre, posicion local, rotacion de amarre, eje, largo
    def bone(n,p,pos,R=None,ax=(0,-1,0),L=.1,base=None): B[n]=dict(parent=p,pos=np.array(pos,float),R=np.eye(3) if R is None else R,ax=ax,len=L)
    y=dict(hips=ty(.90),spine=ty(.985),chest=ty(1.09),neck=ty(1.345),head=ty(1.41))
    bone('hips',None,[0,y['hips'],0],ax=(0,1,0),L=y['spine']-y['hips']); bone('spine','hips',[0,y['spine']-y['hips'],0],ax=(0,1,0),L=y['chest']-y['spine'])
    bone('chest','spine',[0,y['chest']-y['spine'],0],ax=(0,1,0),L=y['neck']-y['chest']); bone('neck','chest',[0,y['neck']-y['chest'],-.012],ax=(0,1,0),L=y['head']-y['neck']); bone('head','neck',[0,y['head']-y['neck'],.008],ax=(0,1,0),L=.225)
    A=np.radians(48); G=np.radians(6)
    fing=[(.0275,.040,(.030,.021,.017),7),(.0095,.0,(.034,.024,.018),1.5),(-.0095,.0,(.031,.022,.018),-4),(-.0275,.0,(.024,.017,.015),-11)]
    for s,q in (('L',1),('R',-1)):
        cy=ty(1.278)-y['chest']
        bone('clav_'+s,'chest',[.025*q,cy,-.008],ax=(q,0,0),L=sx-.025); bone('uarm_'+s,'clav_'+s,[(sx-.025)*q,0,0],rz(A*q),L=ua)
        bone('farm_'+s,'uarm_'+s,[0,-ua,0],L=fa); bone('hand_'+s,'farm_'+s,[0,-fa,0],L=.09*g)
        for k,(z,_,ls,ang) in enumerate(fing):
            p='hand_'+s; yy=-(.083-.0035*(k-1)**2)*g; zz=z*g; R=rx(np.radians(-ang))
            for j,l in enumerate(ls): n=f'f{k+1}{j}_{s}'; bone(n,p,[0,yy,zz],R,L=l*g); p=n; yy=-l*g; zz=0; R=None
        p='hand_'+s; R=rx(np.radians(-42))@rz(np.radians(-22*q)); pos=[-.006*q,-.022*g,.024*g]
        for j,l in enumerate((.036,.028,.022)): n=f'f0{j}_{s}'; bone(n,p,pos,R,L=l*g); p=n; pos=[0,-l*g,0]; R=None if j==1 else rx(np.radians(14))
        bone('thigh_'+s,'hips',[hx*q,hipY-y['hips'],0],rz(G*q),L=th); bone('shin_'+s,'thigh_'+s,[0,-th,0],L=sh); bone('foot_'+s,'shin_'+s,[0,-sh,0],rz(-G*q),ax=(0,0,1),L=.13*g)
    W={}
    for n,b in B.items():
        if b['parent']: Rp,tp=W[b['parent']]; W[n]=(Rp@b['R'],Rp@b['pos']+tp)
        else: W[n]=(b['R'],b['pos'])
    # ---- torso por perfil (alto, medio ancho, frente, espalda, corrimiento z)
    if F: rows=[(.772,.012,.012,.02,0),(.79,.05,.035,.055,-.004),(.815,.115,.062,.088,-.004),(.85,.144,.077,.102,-.004),(.885,.152,.081,.101,-.003),(.92,.145,.081,.091,-.001),(.965,.124,.077,.074,.003),(1.01,.105,.071,.062,.006),(1.045,.101,.069,.060,.006),(1.09,.107,.073,.066,.003),(1.15,.119,.079,.076,-.001),(1.21,.127,.076,.082,-.005),(1.255,.131,.066,.080,-.009),(1.29,.121,.053,.070,-.012),(1.318,.089,.041,.055,-.014),(1.345,.051,.034,.043,-.012),(1.37,.036,.032,.037,-.007),(1.42,.0345,.031,.035,-.002),(1.46,.030,.026,.03,.0)]
    else: rows=[(.772,.012,.012,.02,0),(.79,.05,.038,.055,-.004),(.815,.105,.064,.084,-.004),(.85,.132,.080,.098,-.004),(.885,.138,.084,.096,-.003),(.92,.135,.085,.088,-.001),(.965,.126,.084,.078,.003),(1.01,.120,.082,.072,.005),(1.045,.121,.083,.072,.005),(1.09,.130,.089,.078,.003),(1.15,.148,.097,.090,0),(1.21,.162,.096,.098,-.005),(1.255,.166,.080,.096,-.009),(1.29,.152,.061,.082,-.012),(1.318,.105,.050,.066,-.013),(1.342,.063,.043,.053,-.012),(1.37,.047,.040,.046,-.007),(1.42,.0445,.038,.042,-.002),(1.46,.036,.03,.034,0)]
    torso=Loft([(ty(r[0]),)+r[1:] for r in rows],2.25)
    hy=y['head']
    # cabeza anime: (alto desde la articulacion, medio ancho, cara, nuca)
    hs=1.07 if F else 1.05
    HR=[(-.010,.012,.050,-.02),(-.004,.025,.0635,0),(.008,.0395,.0695,.012),(.026,.0565,.0725,.033),(.045,.0705,.0745,.055),(.066,.0800,.0765,.074),(.092,.0855,.0765,.091),(.122,.0885,.0795,.100),(.15,.0870,.077,.100),(.175,.0775,.066,.09),(.196,.061,.050,.071),(.212,.036,.028,.043),(.219,.01,.008,.012)]
    if not F: HR=[(a,b*(1.0 if a>.06 else 1.12+.25*(a<.012)),c,d) for a,b,c,d in HR]
    head=Loft([(a*hs,b*hs,c*hs,max(d,.012)*hs,0) for a,b,c,d in HR],2.12)
    def fhead(P):
        d=head(P)
        d=smin(d,rcone(P,[0,.057*hs,.0735*hs],[0,.047*hs,.0838*hs],.0034,.0028),.009)
        for q in (1,-1): d=smin(d,ell(P,[.0845*q*hs,.078*hs,-.008],[.010,.024,.0145]),.006)
        for q in (1,-1): d=-smin(-d,ell(P,[.037*q*hs,.072*hs,.0885*hs],[.024,.018,.0115]),.012)  # cuencas suaves
        return d
    arm=Loft([(-ua*.17,.004,.004,.004),(-ua*.13,.021*g,.023*g,.026*g),(-.0,.0345*g,.038*g,.041*g),(ua*.2,.0385*g,.043*g,.043*g),(ua*.45,.035*g,.039*g,.037*g),(ua*.75,.0295*g,.032*g,.032*g),(ua,.0285*g,.029*g,.031*g),(ua*1.06,.02*g,.02*g,.022*g)],2,1,-1)
    fore=Loft([(-.02,.018*g,.018*g,.02*g),(0,.0285*g,.029*g,.031*g),(fa*.18,.032*g,.034*g,.032*g),(fa*.38,.0305*g,.033*g,.030*g),(fa*.7,.0225*g,.026*g,.025*g),(fa*.93,.0165*g,.0215*g,.0215*g),(fa*1.05,.0155*g,.021*g,.021*g)],2,1,-1)
    palm=Loft([(-.012,.0145*g,.020*g,.020*g),(.012*g,.0155*g,.026*g,.024*g),(.04*g,.0150*g,.034*g,.033*g),(.068*g,.0130*g,.0365*g,.036*g),(.086*g,.0105*g,.034*g,.034*g),(.094*g,.004,.02*g,.02*g)],2.5,1,-1)
    t=1. if F else 1.07
    thigh=Loft([(-.07,.02,.03,.03),(-.03,.066*t,.066*t,.078*t),(0,.077*t,.076*t,.084*t),(th*.2,.077*t,.081*t,.078*t),(th*.45,.066*t,.074*t,.066*t),(th*.7,.0525*t,.0585*t,.054*t),(th*.9,.0445*t,.047*t,.047*t),(th,.0425*t,.046*t,.043*t),(th*1.05,.034*t,.036*t,.034*t)],2.05,1,-1)
    shin=Loft([(-.02,.034*t,.037*t,.032*t),(0,.0425*t,.046*t,.042*t),(sh*.1,.041*t,.041*t,.046*t),(sh*.27,.0455*t,.037*t,.060*t),(sh*.42,.043*t,.034*t,.056*t),(sh*.65,.032*t,.0285*t,.038*t),(sh*.85,.0235*t,.0245*t,.0275*t),(sh,.024*t,.026*t,.027*t),(sh*1.05,.022*t,.026*t,.026*t)],2.05,1,-1)
    foot=Loft([(-.052*g,.012,.014,.016,-.045),(-.04*g,.0255*g,.032*g,.024,-.042),(-.015*g,.0285*g,.050*g,.027,-.040),(.02*g,.0285*g,.046*g,.026,-.041),(.06*g,.034*g,.027*g,.024,-.043),(.095*g,.0385*g,.014*g,.021,-.046),(.125*g,.034*g,.008*g,.016,-.050),(.146*g,.012*g,.004,.008,-.055)],2.3,2,1)
    def loc(P,n): R,tt=W[n]; return ((P-tt.astype(f32))@R.astype(f32))
    fr=[.0084,.0088,.0085,.0074]
    def fields(P,bust=True):
        D={}
        tr=torso(P)
        if F and bust:
            for q in (1,-1): tr=smin(tr,ell(P,[.058*q,ty(1.178),.060],[.053,.054,.046]),.03)
        elif not F:
            for q in (1,-1): tr=smin(tr,ell(P,[.070*q,ty(1.195),.055],[.078,.055,.046]),.04)
        for q in (1,-1): tr=smin(tr,ell(P,[.066*q,ty(.862),-.052],[.074,.066,.062] if F else [.066,.062,.056]),.035)
        D['torso']=tr; D['head']=fhead(loc(P,'head'))
        for s in 'LR':
            D['uarm_'+s]=arm(loc(P,'uarm_'+s)); D['farm_'+s]=fore(loc(P,'farm_'+s)); D['hand_'+s]=palm(loc(P,'hand_'+s))
            for k in range(5):
                for j in range(3):
                    n=f'f{k}{j}_{s}'; L=B[n]['len']; r0=(fr[k-1] if k else .0108)*g; a,b=[(1,.93),(.93,.86),(.86,.70)][j]
                    if k==0 and j==0: a=1.35
                    D[n]=rcone(loc(P,n),[0,0,0],[0,-L+(r0*b*.6 if j==2 else 0),0],r0*a,r0*b)
            D['thigh_'+s]=thigh(loc(P,'thigh_'+s)); D['shin_'+s]=shin(loc(P,'shin_'+s)); D['foot_'+s]=foot(loc(P,'foot_'+s))
        return D
    def total(P,bust=True):
        D=fields(P,bust); d=smin(D['torso'],D['head'],.012)
        for s in 'LR':
            a=smin(D['uarm_'+s],D['farm_'+s],.012); h=D['hand_'+s]
            for k in range(5):
                f=D[f'f{k}0_{s}']
                for j in (1,2): f=smin(f,D[f'f{k}{j}_{s}'],.002)
                h=smin(h,f,.012 if k==0 else .005)
            a=smin(a,h,.012); d=smin(d,a,.034)
            l=smin(smin(D['thigh_'+s],D['shin_'+s],.014),D['foot_'+s],.02); l=np.maximum(l,.0015-P[...,1]); d=smin(d,l,.03)
        return d
    # ---- malla: evaluacion fina solo cerca de la superficie
    st=.0032; ext=max(abs(W['f22_L'][1][0]),.4)+.06; lo=np.array([-ext,-.006,-.15]); hi=np.array([ext,hy+.25,.20]); n=(np.ceil((hi-lo)/st/8).astype(int)*8)
    V=np.ones(n,f32)*.05; ax=[lo[i]+(np.arange(n[i]//8)*8+3.5)*st for i in range(3)]; C=np.stack(np.meshgrid(*ax,indexing='ij'),-1).astype(f32); cv=total(C.reshape(-1,3)).reshape(C.shape[:3])
    V=np.repeat(np.repeat(np.repeat(np.clip(cv,-.05,.05),8,0),8,1),8,2); near=np.argwhere(np.abs(cv)<st*8*1.15)
    o=np.stack(np.meshgrid(*[np.arange(8)]*3,indexing='ij'),-1).reshape(-1,3)
    for i in range(0,len(near),1200):
        nb=near[i:i+1200]; I=(nb[:,None]*8+o[None]).reshape(-1,3); V[I[:,0],I[:,1],I[:,2]]=total((lo+I*st).astype(f32))
    vs,fc,_,_=marching_cubes(V,0.,spacing=(st,)*3); vs=(vs+lo).astype(f32); full=len(fc)
    vs,fc=fs.simplify(vs,fc.astype(np.int32),target_reduction=1-40000/len(fc)); vs=vs.astype(f32)
    def grad(P,e=.0012): return np.stack([total(P+np.eye(3,dtype=f32)[i]*e)-total(P-np.eye(3,dtype=f32)[i]*e) for i in range(3)],-1)
    for _ in range(2):  # pega los vertices a la superficie exacta
        gr=grad(vs)/.0024; vs=(vs-np.clip(total(vs),-.003,.003)[:,None]*gr/np.maximum((gr**2).sum(-1,keepdims=True),.2)).astype(f32)
    print('min',vs.min(0),'max',vs.max(0)); N=grad(vs); N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-9
    hw=Loft.__call__ and loc(vs,'head'); q=(hw-np.array([0,.09*hs,-.01]))/np.array([.085,.115,.088])**2/hs; q/=np.linalg.norm(q,axis=1,keepdims=True); m=np.clip((hw[:,2]-.0)/.04,0,1)*np.clip((hw[:,1]+.002)/.02,0,1)*.78; N=N*(1-m[:,None])+q*m[:,None]; N/=np.linalg.norm(N,axis=1,keepdims=True)  # cara con sombra limpia
    m=np.clip((ty(.875)-Y0(vs))/.03,0,1)*np.clip((.075-np.abs(vs[:,0]))/.03,0,1)*np.clip((Y0(vs)-ty(.755))/.02,0,1); N[:,1]*=(1-.92*m); N[:,0]*=(1-.7*m); N/=np.linalg.norm(N,axis=1,keepdims=True)
    tri=vs[fc]; fn=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    if (fn*N[fc[:,0]]).sum()<0: fc=fc[:,[0,2,1]]
    # ---- pesos
    names=list(B); ix={n:i for i,n in enumerate(names)}; D=fields(vs); Wt=np.zeros((len(vs),len(names)),f32)
    sm=lambda a,b,v:(lambda q:q*q*(3-2*q))(np.clip((v-a)/(b-a),0,1)); Y=vs[:,1]
    keys=['torso']+[k for k in D if k!='torso']; M=np.stack([D[k] for k in keys],1); R_=np.exp(-(M-M.min(1,keepdims=True))/.006); R_/=R_.sum(1,keepdims=True)
    tw=R_[:,0]; a=sm(ty(.915),ty(1.0),Y); b=sm(ty(1.02),ty(1.13),Y); c=sm(ty(1.325),ty(1.375),Y); d=sm(ty(1.395),ty(1.43),Y)
    Wt[:,ix['hips']]=tw*(1-a); Wt[:,ix['spine']]=tw*a*(1-b); Wt[:,ix['chest']]=tw*b*(1-c); Wt[:,ix['neck']]=tw*c*(1-d); Wt[:,ix['head']]=tw*c*d
    for i,k in enumerate(keys[1:],1): Wt[:,ix[k]]+=R_[:,i]
    for s,q in (('L',1),('R',-1)):  # hombro: la clavicula lleva parte del pecho
        cl=sm(.05,.13,vs[:,0]*q)*sm(ty(1.2),ty(1.28),Y)*.8*Wt[:,ix['chest']]; Wt[:,ix['clav_'+s]]+=cl; Wt[:,ix['chest']]-=cl
    E=np.vstack([fc[:,[0,1]],fc[:,[1,2]],fc[:,[2,0]]]); E=np.vstack([E,E[:,::-1]]); Ad=sp.csr_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(len(vs),)*2); Ad.data[:]=1; Ad=sp.diags(1/np.maximum(np.asarray(Ad.sum(1)).ravel(),1))@Ad
    isf=Wt[:,[i for n,i in ix.items() if n[0]=='f' and n[1].isdigit()]].sum(1)+Wt[:,ix['hand_L']]+Wt[:,ix['hand_R']]
    S0=Wt.copy(); big=Wt
    for it in range(7):
        big=.4*big+.6*(Ad@big)
        if it==1: small=big.copy()
    k=np.clip(isf*1.3,0,1)[:,None]; Wt=big*(1-k)+small*k
    hd=sm(hy+.0,hy+.03,Y)[:,None]*(np.abs(vs[:,0:1])<.12); Wt=Wt*(1-hd); Wt[:,ix['head']]+=hd[:,0]
    top=np.argsort(-Wt,1)[:,:4]; tw4=np.take_along_axis(Wt,top,1); tw4/=tw4.sum(1,keepdims=True)
    # ---- traje (signo: >0 dentro), y morph de pecho
    la=[loc(vs,'uarm_'+s) for s in 'LR']; suit=np.full(len(vs),-1.,f32); rr=np.sqrt(vs[:,0]**2+(vs[:,2]*1.0)**2)
    neckline=ty(1.305 if F else 1.325)-Y-np.clip(vs[:,2],0,1)*(.55 if F else .25)+np.abs(vs[:,0])*.34
    arm_out=np.minimum.reduce([np.where(vs[:,0]*q>0,(.052 if F else .085)+l[:,1],9) for q,l in zip((1,-1),la)]); arm_out=np.maximum.reduce([arm_out,(sx-.012-np.abs(vs[:,0]))*1.4,ty(1.12)-Y-sum(Wt[:,ix[n]] for n in names if n[:4] in('uarm','farm','hand') or n[1].isdigit())*.6])
    leg=[loc(vs,'thigh_'+s) for s in 'LR']; legd=np.minimum.reduce([np.where(vs[:,0]*q>0,(.085 if F else .15)+l[:,1]-np.abs(l[:,0])*0,9) for q,l in zip((1,-1),leg)])
    suit=np.minimum.reduce([neckline,arm_out*.8,legd])
    isarm=sum(Wt[:,ix[n]] for n in names if n[:4] in('farm','hand') or n[1].isdigit()); suit=np.where(isarm>.45,-.1,suit)
    dz=np.zeros(len(vs),f32)
    if F:
        m=(vs[:,2]>.02)&(Y>ty(1.08))&(Y<ty(1.27))&(np.abs(vs[:,0])<.125); P=vs[m].copy(); z1=P[:,2].copy()
        for _ in range(14): P[:,2]-=np.clip(total(P,False),-.01,.01)*.9; 
        for _ in range(14): P[:,2]=np.clip(P[:,2]-total(P,False)*.7,.0,.2)
        dz[m]=np.clip(z1-P[:,2],0,.07)
    # parche de la cara para dibujar ojos y boca (rejilla x,y proyectada)
    gx,gy=np.meshgrid(np.linspace(-.076,.076,25)*hs,np.linspace(-.006,.150,27)*hs); FP=np.stack([gx,gy,np.full_like(gx,.12)],-1).reshape(-1,3).astype(f32)
    for _ in range(90): FP[:,2]-=np.clip(fhead(FP),-.02,.02)*.8
    b64=lambda a:base64.b64encode(a.tobytes()).decode()
    Q=lambda a:np.round(a*16000).astype('<i2')
    print(sex,'v',len(vs),'t',len(fc),'de',full,'alto',round(float(vs[:,1].max()),3))
    return dict(bones={n:dict(parent=b['parent'],pos=[round(float(v),5) for v in b['pos']],q=quat(b['R']),ax=list(b['ax']),len=round(float(b['len']),4)) for n,b in B.items()},names=names,n=len(vs),
        p=b64(Q(vs)),nr=b64(np.round(N*127).astype('i1')),i=b64(fc.astype('<u2')),wi=b64(top.astype('u1')),ww=b64(np.round(tw4*255).astype('u1')),suit=b64(np.round(np.clip(suit,-.12,.12)*1000).astype('i1')),dz=b64(Q(dz)),hs=hs,face=dict(w=25,h=27,p=b64(Q(FP)))),head,hs
Y0=lambda v:v[:,1]
def quat(R):
    w=np.sqrt(max(0,1+R[0,0]+R[1,1]+R[2,2]))/2; return [round(float(v),5) for v in((R[2,1]-R[1,2])/(4*w),(R[0,2]-R[2,0])/(4*w),(R[1,0]-R[0,1])/(4*w),w)]
if __name__=='__main__':
    out={}
    for s in('mujer','hombre'): t=time.time(); out[s],_,_=build(s); print(round(time.time()-t,1),'s')
    open(sys.argv[1],'w').write('/* Figura anime de FPSpaint, generada con tools/gen_anime.py */\nwindow.ANIME='+json.dumps(out,separators=(',',':'))+';\n')
