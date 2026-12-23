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
def smax(a,b,k): return -smin(-a,-b,k)
def cut(d,g,k): return smax(d,-g,k)          # surco suave
def suave(v,sg=16):
    from scipy.ndimage import gaussian_filter1d; e=np.minimum(np.arange(600),np.arange(600)[::-1]); w=np.clip(e/70.,0,1); return v*(1-w)+gaussian_filter1d(v,sg,mode='nearest')*w
class Loft:
    """tubo con perfil: filas (s, medio ancho, frente, atras, corrimiento) a lo largo de un eje"""
    def __init__(s,rows,n=2.0,ax=1,sg=1):
        R=np.array([list(r)+[0]*(5-len(r)) for r in rows],float); s.lo,s.hi=R[0,0],R[-1,0]; s.f=[PchipInterpolator(R[:,0],R[:,i]) for i in range(1,5)]; s.n=n; s.ax=ax; s.sg=sg
        s.tab=np.linspace(s.lo,s.hi,600); s.v=[suave(g(s.tab)) for g in s.f]
    def __call__(s,P):
        t=P[...,s.ax]*s.sg; u=P[...,0]; w=P[...,2] if s.ax==1 else P[...,1]
        tc=np.clip(t,s.lo,s.hi); W,F,B,O=[np.interp(tc,s.tab,v) for v in s.v]; w=w-O; D=np.where(w>0,F,B); W=np.maximum(W,1e-3); D=np.maximum(D,1e-3)
        a=np.abs(u)/W; b=np.abs(w)/D; k=(a**s.n+b**s.n)**(1/s.n); g=np.sqrt((a/W)**2+(b/D)**2)/np.maximum(k,1e-3)
        d=np.where(k>.05,(k-1)/np.maximum(g,1e-3),-np.minimum(W,D)); e=np.maximum(s.lo-t,t-s.hi)
        return np.where(e>0,np.sqrt(np.maximum(d,0)**2+e**2),d).astype(f32)
def sup(L,x,t,back=False):
    '''z de la superficie de un perfil en (x,t)'''
    W,F,B,O=[float(np.interp(t,L.tab,v)) for v in L.v]; k=max(0,1-min(1,abs(x)/W)**L.n)**(1/L.n); return O-B*k if back else O+F*k
def rz(a): c,s=np.cos(a),np.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1.]])
def rx(a): c,s=np.cos(a),np.sin(a); return np.array([[1,0,0],[0,c,-s],[0,s,c]])

def build(sex):
    F=sex=='mujer'; g=1 if F else 1.16
    ua,fa,th,sh=(.250,.222,.437,.432) if F else (.272,.245,.440,.436); ank=.066
    hipY=ank+sh+th; sx=.150 if F else .194; hx=.086 if F else .084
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
        cy=ty(1.288 if F else 1.284)-y['chest']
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
    if F: rows=[(.772,.012,.012,.02,0),(.79,.05,.038,.055,-.004),(.815,.118,.066,.088,-.004),(.85,.150,.080,.102,-.004),(.885,.158,.083,.101,-.003),(.92,.150,.082,.091,-.001),(.965,.123,.076,.074,.003),(1.01,.098,.069,.062,.006),(1.045,.093,.067,.060,.006),(1.09,.101,.071,.066,.003),(1.15,.114,.077,.076,-.001),(1.21,.122,.074,.080,-.005),(1.255,.125,.064,.078,-.009),(1.29,.115,.051,.068,-.012),(1.318,.082,.040,.053,-.014),(1.345,.048,.034,.042,-.012),(1.37,.036,.032,.037,-.007),(1.42,.0345,.031,.035,-.002),(1.46,.030,.026,.03,.0)]
    else: rows=[(.772,.012,.012,.02,0),(.79,.05,.038,.055,-.004),(.815,.105,.064,.084,-.004),(.85,.132,.080,.098,-.004),(.885,.138,.084,.096,-.003),(.92,.135,.085,.088,-.001),(.965,.126,.084,.078,.003),(1.01,.120,.082,.072,.005),(1.045,.121,.083,.072,.005),(1.09,.130,.089,.078,.003),(1.15,.148,.097,.090,0),(1.21,.162,.096,.098,-.005),(1.255,.166,.080,.096,-.009),(1.29,.152,.061,.082,-.012),(1.318,.105,.050,.066,-.013),(1.342,.063,.043,.053,-.012),(1.37,.047,.040,.046,-.007),(1.42,.0445,.038,.042,-.002),(1.46,.036,.03,.034,0)]
    torso=Loft([(ty(r[0]),)+r[1:] for r in rows],2.25)
    hy=y['head']
    # cabeza anime: (alto desde la articulacion, medio ancho, cara, nuca)
    hs=1.13 if F else 1.08
    HR=[(-.010,.012,.050,-.02),(-.004,.025,.0635,0),(.008,.0395,.0695,.012),(.026,.0565,.0725,.033),(.045,.0705,.0745,.055),(.066,.0800,.0765,.074),(.092,.0855,.0765,.091),(.122,.0885,.0795,.100),(.15,.0870,.077,.100),(.175,.0775,.066,.09),(.196,.061,.050,.071),(.212,.036,.028,.043),(.219,.01,.008,.012)]
    if not F: HR=[(a,b*float(np.interp(a,[-.01,.008,.045,.08,.1],[1.40,1.30,1.07,1.0,1.0])),c,d) for a,b,c,d in HR]
    head=Loft([(a*hs,b*hs,c*hs,max(d,.012)*hs,0) for a,b,c,d in HR],2.12)
    def fhead(P):
        d=head(P)
        for q in (1,-1):   # orejas simples
            e=ell(P,[.0880*q*hs,.076*hs,-.012],[.0085,.0270,.0165]); e=cut(e,ell(P,[.0975*q*hs,.079*hs,-.009],[.0050,.0170,.0095]),.004); d=smin(d,e,.005)
        return d
    arm=Loft([(-ua*.17,.004,.004,.004),(-ua*.11,.018*g,.021*g,.024*g),(-.0,.0310*g,.035*g,.038*g),(ua*.2,.0340*g,.038*g,.038*g),(ua*.45,.0290*g,.033*g,.031*g),(ua*.75,.0260*g,.028*g,.028*g),(ua,.0275*g,.028*g,.029*g),(ua*1.06,.02*g,.02*g,.022*g)],2,1,-1)
    fore=Loft([(-.02,.018*g,.018*g,.02*g),(0,.0285*g,.029*g,.031*g),(fa*.18,.0285*g,.030*g,.029*g),(fa*.38,.0265*g,.029*g,.027*g),(fa*.7,.0205*g,.024*g,.023*g),(fa*.93,.0165*g,.0215*g,.0215*g),(fa*1.05,.0155*g,.021*g,.021*g)],2,1,-1)
    palm=Loft([(-.012,.0145*g,.020*g,.020*g),(.012*g,.0155*g,.026*g,.024*g),(.04*g,.0150*g,.034*g,.033*g),(.068*g,.0130*g,.0365*g,.036*g),(.086*g,.0105*g,.034*g,.034*g),(.094*g,.004,.02*g,.02*g)],2.5,1,-1)
    t=1. if F else 1.07
    thigh=Loft([(-.10,.01,.02,.02),(-.05,.050*t,.055*t,.066*t),(0,.0715*t,.074*t,.082*t),(th*.12,(.080 if F else .0745)*t,.079*t,.081*t),(th*.25,(.0785 if F else .0700)*t,.077*t,.074*t),(th*.45,(.066 if F else .059)*t,.068*t,.061*t),(th*.7,.0480*t,.0525*t,.049*t),(th*.9,.0410*t,.043*t,.044*t),(th,.0385*t,.042*t,.040*t),(th*1.04,.028*t,.032*t,.030*t)],2.05,1,-1)
    shin=Loft([(-.02,.028*t,.032*t,.028*t),(0,.0375*t,.041*t,.038*t),(sh*.1,.0385*t,.038*t,.043*t),(sh*.27,.0405*t,.034*t,.052*t),(sh*.42,.0370*t,.031*t,.047*t),(sh*.65,.0275*t,.0270*t,.034*t),(sh*.85,.0235*t,.0245*t,.0275*t),(sh,.024*t,.026*t,.027*t),(sh*1.05,.022*t,.026*t,.026*t)],2.05,1,-1)
    foot=Loft([(-.052*g,.012,.014,.016,-.045),(-.04*g,.0255*g,.032*g,.024,-.042),(-.015*g,.0285*g,.050*g,.027,-.040),(.02*g,.0285*g,.046*g,.026,-.041),(.06*g,.034*g,.027*g,.024,-.043),(.095*g,.0385*g,.014*g,.021,-.046),(.125*g,.034*g,.008*g,.016,-.050),(.146*g,.012*g,.004,.008,-.055)],2.3,2,1)
    mk=.35 if F else .7   # cuanto se marca el musculo
    kk=lambda v:v*(2.9 if F else 1.7)
    def m_uarm(P,q):
        d=arm(P)
        d=smin(d,smin(ell(P,[.0070*q*g,-ua*.17,0],[.0375*g,ua*.33,.0430*g]),rcone(P,[.012*q*g,-ua*.16,0],[.0185*q*g,-ua*.50,.002],.0330*g,.0120*g),.012),kk(.007))
        d=smin(d,ell(P,[-.004*q*g,-ua*.60,(.013+.004*mk)*g],[.0215*g,ua*.29,.0215*g]),kk(.008))
        d=smin(d,ell(P,[.006*q*g,-ua*.50,-(.014+.004*mk)*g],[.026*g,ua*.31,.0225*g]),kk(.008))
        return smin(d,ell(P,[-.002*q,-ua*1.0,-.0235*g],[.011*g,.017*g,.011*g]),.010)
    def m_fore(P,q):
        d=fore(P)
        d=smin(d,ell(P,[.013*q*g,-fa*.20,.010*g],[.0205*g,fa*.33,.0225*g]),kk(.008))
        d=smin(d,ell(P,[-.012*q*g,-fa*.25,-.004*g],[.0205*g,fa*.33,.0255*g]),kk(.008))
        return smin(d,ell(P,[.009*q*g,-fa*.945,-.0135*g],[.0085*g,.011*g,.0085*g]),.008)
    def m_hand(P,q):
        d=palm(P)
        d=smin(d,ell(P,[-.008*q*g,-.036*g,.019*g],[.0125*g,.030*g,.0155*g]),.008)
        d=smin(d,ell(P,[-.008*q*g,-.044*g,-.021*g],[.0110*g,.032*g,.0125*g]),.008)
        d=cut(d,ell(P,[-.024*q*g,-.052*g,.000],[.0130*g,.024*g,.011*g]),.008)
        for k in range(4): d=smin(d,ell(P,[.0045*q*g,-(.083-.0035*(k)**2)*g+.002,fing[k][0]*g],[.0085*g,.0095*g,.0080*g]),.005)
        return d
    def m_thigh(P,q):
        d=thigh(P)
        d=smin(d,ell(P,[.002*q*t,-th*.43,(.036+.006*mk)*t],[.031*t,th*.37,.034*t]),kk(.012))
        d=smin(d,ell(P,[(.0350 if F else .0285)*q*t,-th*(.30 if F else .42),.008*t],[(.0460 if F else .0350)*t,th*(.46 if F else .40),(.050 if F else .041)*t]),kk(.012))
        d=smin(d,ell(P,[-.0225*q*t,-th*.80,(.018+.004*mk)*t],[.0225*t,th*.145,.0240*t]),kk(.008))
        d=smin(d,ell(P,[-.033*q*t,-th*.24,-.002*t],[.0475*t,th*.42,.057*t]),.018)
        for w in (.020,-.018): d=smin(d,ell(P,[w*q*t,-th*.52,-(.029+.005*mk)*t],[.0225*t,th*.36,.0275*t]),kk(.009))
        d=smin(d,ell(P,[0,-th*.992,.0355*t],[.0165*t,.0225*t,.0150*t]),.008)
        return d
    def m_shin(P,q):
        d=shin(P)
        d=smin(d,ell(P,[-.0190*q*t,-sh*.290,-(.026+.005*mk)*t],[.0265*t,sh*.200,.0275*t]),kk(.008))
        d=smin(d,ell(P,[.0215*q*t,-sh*.250,-(.022+.005*mk)*t],[.0265*t,sh*.185,.0270*t]),kk(.008))
        d=smin(d,ell(P,[.0115*q*t,-sh*.32,.0130*t],[.0190*t,sh*.27,.0190*t]),kk(.009))
        d=smin(d,rcone(P,[0,-sh*.60,-.026*t],[0,-sh*1.0,-.0275*t],.0125*t,.0080*t),.010)
        d=smin(d,ell(P,[0,-.036,.0335*t],[.0110*t,.016,.0110*t]),.009)
        d=smin(d,ell(P,[-.0190*q*t,-sh*.975,.002],[.0105*t,.0135,.0125*t]),.008)
        d=smin(d,ell(P,[.0200*q*t,-sh*.998,-.006],[.0100*t,.0145,.0115*t]),.008)
        return cut(d,ell(P,[0,.002,-.066*t],[.017*t,.028,.022*t]),.018)
    foot=Loft([(-.052*g,.012,.014,.016,-.045),(-.04*g,.0245*g,.032*g,.024,-.042),(-.015*g,.0275*g,.050*g,.027,-.040),(.02*g,.0285*g,.046*g,.026,-.041),(.06*g,.0350*g,.027*g,.024,-.043),(.088*g,.0385*g,.0135*g,.021,-.046),(.104*g,.0370*g,.008*g,.018,-.049),(.112*g,.030*g,.003,.012,-.053)],2.3,2,1)
    TOE=[(-.0235,.142,.0108),(-.0065,.140,.0078),(.0070,.133,.0073),(.0195,.124,.0069),(.0305,.113,.0067)]
    def m_foot(P,q):
        d=foot(P)
        d=cut(d,ell(P,[-.040*q*g,-.070,.025*g],[.024*g,.020,.040*g]),.014)   # arco del pie
        d=smin(d,ell(P,[-.0270*q*g,-.053,.092*g],[.0145*g,.0125*g,.018*g]),.010)
        for x_,z_,r_ in TOE: d=smin(d,smin(rcone(P,[x_*.92*q*g,-.050,(z_-.040)*g],[x_*q*g,-.0665+r_*g+.001,(z_-.004)*g],r_*.92*g,r_*g),ell(P,[x_*q*g,-.0665+r_*g,(z_-.002)*g],[r_*1.05*g,r_*.95*g,r_*1.15*g]),.003),.0045)
        return d
    # ---- musculos del torso
    Z=lambda x,yy,b=False: sup(torso,x,ty(yy),b)
    wx=1. if F else 1.22
    def m_torso(P,bust=True):
        d=torso(P)
        for q in (1,-1):
            Pq=P
            d=smin(d,rcone(Pq,[.020*q,ty(1.374 if F else 1.388),-.028],[sx*.84*q,ty(1.303),-.020],.016*wx,.012*wx),.026)            # trapecio
            d=smin(d,ell(Pq,[(.084 if F else .116)*q,ty(1.200),-.034],[(.030 if F else .040),(.120 if F else .125),.038]),.050)                                 # dorsal
            d=smin(d,ell(Pq,[.066*q*(1 if F else .95),ty(.862),-.052],[.074,.068,.064] if F else [.064,.066,.058]),.028)  # gluteo
            d=smin(d,ell(Pq,[.105*q*(1 if F else .96),ty(.915),-.028],[.046,.050,.050]),.030)                       # gluteo medio
            d=smin(d,ell(Pq,[.075*wx*q,ty(1.215),Z(.075*wx,1.215,True)+.011],[.042*wx,.062,.0125]),.030)  # escapula
            d=smin(d,rcone(Pq,[.040*wx*q,ty(1.262),Z(.040*wx,1.262,True)+.009],[.108*wx*q,ty(1.288),-.052],.0090,.0110),.018)
            d=smin(d,ell(Pq,[.026*wx*q,ty(1.0),Z(.026,1.0,True)+.008],[.018*wx,.115,.0155+.003*mk]),kk(.012))       # lumbares
            if F and bust:
                d=smin(d,ell(Pq,[.058*q,ty(1.170),.056],[.0535,.0525,.0480]),.022)
                d=smin(d,rcone(Pq,[.060*q,ty(1.205),.050],[.118*q,ty(1.268),.018],.026,.018),.026)
            elif not F:
                d=smin(d,smin(ell(Pq,[.058*q,ty(1.203),Z(.058,1.203)-.020],[.066,.054,.0320]),ell(Pq,[.108*q,ty(1.222),Z(.108,1.222)-.022],[.060,.050,.0330]),.025),.016)
                d=smin(d,rcone(Pq,[.085*q,ty(1.225),Z(.085,1.225)-.022],[.165*q,ty(1.270),.010],.032,.024),.026)
            else: d=smin(d,rcone(Pq,[.045*q,ty(1.21),Z(.045,1.21)-.022],[.118*q,ty(1.268),.014],.026,.018),.026)
            for k in range(0):                                                                         # costillas / serrato
                yy=1.085+.030*k; xx=(.098 if F else .130)+.003*k; d=smin(d,rcone(Pq,[xx*q,ty(yy),.018],[(xx-.022)*q,ty(yy-.018),Z(xx-.022,yy-.018)-.006],.0058,.0048),.016)
            # abdomen
            for yy,ry,xx in () if F else ((1.075,.022,.026),(1.028,.023,.027),(.982,.024,.026),(.922,.045,.022)):
                d=smin(d,ell(Pq,[xx*wx*q,ty(yy),Z(xx*wx,yy)-.0085],[.0225*wx,ry,.0068 if F else .0122]),.020 if F else .017)
            d=smin(d,ell(Pq,[.094*wx*(1.0 if F else .97)*q,ty(.985),.012],[.023*wx,.080,.050]),.032)                    # oblicuo
            if not F:
                d=cut(d,rcone(Pq,[.012*q,ty(1.118),Z(.012,1.118)+(.0080 if F else .0055)],[.078*wx*q,ty(1.052),Z(.078*wx,1.052)+(.0100 if F else .0095)],.0060,.0055),.018)   # arco costal
                d=cut(d,rcone(Pq,[.092*q,ty(.925),Z(.092,.925)+.0125],[.036*q,ty(.838),Z(.036,.838)+.007],.0070,.0060),.020)   # ingle
            d=smin(d,rcone(Pq,[.017*q,ty(1.300),Z(.017,1.300)-.0045],[.062*wx*q,ty(1.309),.026 if F else .032],.0072,.0062),.007)  # clavicula
            d=smin(d,rcone(Pq,[.062*wx*q,ty(1.309),.026 if F else .032],[(sx-.020)*q,ty(1.312),-.002],.0062,.0080),.008)
            d=smin(d,rcone(Pq,[.034*q*(1 if F else 1.16),ty(1.430),-.014],[.013*q,ty(1.312),Z(.013,1.312)-.004],.0095*wx,.0058*wx),.013) # esternocleido
        d=smin(d,ell(P,[0,ty(.822),.004],[.040,.046,.052]),.030)                                                     # pelvis
        d=cut(d,rcone(P,[0,ty(1.27),Z(0,1.27)+(.0125 if F else .0105)],[0,ty(1.10),Z(0,1.10)+.0105],.0080,.0070),.016)               # esternon
        d=cut(d,rcone(P,[0,ty(1.10),Z(0,1.10)+(.0095 if F else .0085)],[0,ty(.95),Z(0,.95)+(.0095 if F else .0080)],.0065,.0055),.016)                    # linea alba
        d=cut(d,ell(P,[0,ty(1.313),Z(0,1.313)+.004],[.011,.011,.010]),.008)                                          # hueco del cuello
        d=cut(d,ell(P,[0,ty(.978),Z(0,.978)+.002],[.0050,.0070,.0080]),.005)                                         # ombligo
        d=cut(d,rcone(P,[0,ty(1.33),Z(0,1.33,True)-.014],[0,ty(.955),Z(0,.955,True)-.0120],.0115,.0115),.028)          # columna
        return cut(d,rcone(P,[0,ty(.915),Z(0,.915,True)-.012],[0,ty(.80),-.110],.008,.012),.012)                       # entre gluteos
    def loc(P,n): R,tt=W[n]; return ((P-tt.astype(f32))@R.astype(f32))
    fr=[.0084,.0088,.0085,.0074]
    def fields(P,bust=True):
        D={}
        tr=m_torso(P,bust)
        D['torso']=tr; D['head']=fhead(loc(P,'head'))
        for s in 'LR':
            D['uarm_'+s]=m_uarm(loc(P,'uarm_'+s),1 if s=='L' else -1); D['farm_'+s]=m_fore(loc(P,'farm_'+s),1 if s=='L' else -1); D['hand_'+s]=m_hand(loc(P,'hand_'+s),1 if s=='L' else -1)
            for k in range(5):
                for j in range(3):
                    n=f'f{k}{j}_{s}'; L=B[n]['len']; r0=(fr[k-1] if k else .0108)*g; a,b=[(1,.93),(.93,.86),(.86,.70)][j]
                    if k==0 and j==0: a=1.35
                    D[n]=rcone(loc(P,n),[0,0,0],[0,-L+(r0*b*.6 if j==2 else 0),0],r0*a,r0*b)
            D['thigh_'+s]=m_thigh(loc(P,'thigh_'+s),1 if s=='L' else -1); D['shin_'+s]=m_shin(loc(P,'shin_'+s),1 if s=='L' else -1); D['foot_'+s]=m_foot(loc(P,'foot_'+s),1 if s=='L' else -1)
        return D
    def total(P,bust=True):
        D=fields(P,bust); d=smin(D['torso'],D['head'],.012)
        for s in 'LR':
            a=smin(D['uarm_'+s],D['farm_'+s],.012); h=D['hand_'+s]
            for k in range(5):
                f=D[f'f{k}0_{s}']
                for j in (1,2): f=smin(f,D[f'f{k}{j}_{s}'],.002)
                h=smin(h,f,.012 if k==0 else .005)
            a=smin(a,h,.012); d=smin(d,a,.030)
            l=smin(smin(D['thigh_'+s],D['shin_'+s],.009),D['foot_'+s],.014); l=np.maximum(l,.0015-P[...,1]); d=smin(d,l,.045)
        return d
    # ---- malla: evaluacion fina solo cerca de la superficie
    st=.0032; ext=max(abs(W['f22_L'][1][0]),.4)+.06; lo=np.array([-ext,-.006,-.15]); hi=np.array([ext,hy+.28,.20]); n=(np.ceil((hi-lo)/st/8).astype(int)*8)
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
    S0=Wt.copy(); big=Wt; k_=np.clip(1-isf*1.5,0,1)[:,None]
    for _ in range(7): N=N*(1-.55*k_)+(Ad@N)*.55*k_
    N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-9
    for it in range(7):
        big=.4*big+.6*(Ad@big)
        if it==1: small=big.copy()
    k=np.clip(isf*1.3,0,1)[:,None]; Wt=big*(1-k)+small*k
    hd=sm(hy+.0,hy+.03,Y)[:,None]*(np.abs(vs[:,0:1])<.12); Wt=Wt*(1-hd); Wt[:,ix['head']]+=hd[:,0]
    top=np.argsort(-Wt,1)[:,:4]; tw4=np.take_along_axis(Wt,top,1); tw4/=tw4.sum(1,keepdims=True)
    # ---- pliegues (concavidad) y partes de maniqui (signo alternado: la linea va en 0)
    h1=.007; cav=np.clip((1-np.clip(total(vs+N*h1)/h1,-1,1.6))*1.5,-.5,1)
    for _ in range(2): cav=.5*cav+.5*(Ad@cav)
    dz=np.zeros(len(vs),f32)
    if F:
        m=(vs[:,2]>.02)&(Y>ty(1.08))&(Y<ty(1.27))&(np.abs(vs[:,0])<.125); P=vs[m].copy(); z1=P[:,2].copy()
        for _ in range(14): P[:,2]-=np.clip(total(P,False),-.01,.01)*.9; 
        for _ in range(14): P[:,2]=np.clip(P[:,2]-total(P,False)*.7,.0,.2)
        dz[m]=np.clip(z1-P[:,2],0,.07)
    # ---- lineas de construccion: se proyectan sobre la malla y se guardan como (triangulo, baricentricas)
    from scipy.spatial import cKDTree
    tv=vs[fc].astype(float); kd=cKDTree(tv.mean(1)); LN=[]
    def bary(p):
        _,c=kd.query(p,k=16); best=(9,)
        for t in c:
            a,b,c_=tv[t]; v0,v1,v2=b-a,c_-a,p-a; d00,d01,d11,d20,d21=v0@v0,v0@v1,v1@v1,v2@v0,v2@v1; den=d00*d11-d01*d01
            if den<1e-16: continue
            v=(d11*d20-d01*d21)/den; w=(d00*d21-d01*d20)/den; B_=np.clip([1-v-w,v,w],0,1); B_/=B_.sum(); e=np.linalg.norm(B_@tv[t]-p)
            if e<best[0]: best=(e,t,B_)
        return best
    def march(O_,dr,f,n=110):
        P=np.array(O_,f32); dr=np.array(dr,f32)
        for _ in range(n): P=P+dr*np.clip(f(P),-.02,.03)[:,None]*.75
        return P
    def add(P,w):
        P=np.asarray(P,float); out=[]
        for p in P:
            e,t,B_=bary(p)
            if e>.012: continue
            out+= [int(i) for i in fc[t]]+[int(round(B_[0]*250)),int(round(B_[1]*250))]
        if len(out)>=10: LN.append([w]+out)
    def crv(pts,n=26):
        pts=np.array(pts,float); u=np.r_[0,np.cumsum(np.linalg.norm(np.diff(pts,axis=0),axis=1))]; uu=np.linspace(0,u[-1],n); return np.stack([PchipInterpolator(u,pts[:,k])(uu) for k in range(pts.shape[1])],1)
    def front(pts,w,back=False,n=26,f=None):   # puntos (x,y) vistos de frente
        c=crv(pts,n); z=-.3 if back else .3; P=march(np.c_[c,np.full(len(c),z)],[[0,0,1. if back else -1.]],f or total); add(P if f else P[P[:,2]<.0] if back else P[P[:,2]>-.026],w)
    def ring(f,a0,a1,yf,w,c=(0,0),r=.2,n=40,R=None,tt=None):  # anillo: angulo 0 = frente
        a=np.radians(np.linspace(a0,a1,n)); yv=np.array([yf(t) for t in a]); O_=np.c_[c[0]+np.sin(a)*r,yv,c[1]+np.cos(a)*r]; dr=np.c_[-np.sin(a),0*a,-np.cos(a)]; P=march(O_,dr,f)
        if R is not None: P=P@R.T+tt
        add(P,w)
    Hh=lambda P:fhead(loc(P,'head')); T_=m_torso
    # cabeza
    Rh,th_=W['head']; hc=lambda f:(lambda P:f(P))
    front([(0,hy+.215*hs),(0,hy+.10*hs),(0,hy+.0)],1,n=30,f=Hh); front([(0,hy+.215*hs),(0,hy+.10*hs),(0,hy+.02)],1,True,n=24,f=Hh)
    ring(head,-88,88,lambda a:(.078+.012*(1-np.cos(a)))*hs,1,R=Rh,tt=th_)
    # tronco
    front([(0,ty(1.375)),(0,ty(1.1)),(0,ty(.785))],1,n=46); front([(0,ty(1.40)),(0,ty(1.1)),(0,ty(.86))],1,True,n=40)
    for q in (1,-1):
        front([(.033*q,ty(1.388)),(.024*q,ty(1.345)),(.010*q,ty(1.308))],1)
        front([(.009*q,ty(1.303)),(.035*q,ty(1.306)),(.075*wx*q,ty(1.316)),((sx-.028)*q,ty(1.318))],2)
        if F: front([(.016*q,ty(1.142)),(.036*q,ty(1.121)),(.062*q,ty(1.114)),(.088*q,ty(1.124)),(.106*q,ty(1.150))],3)
        else: front([(.014*q,ty(1.176)),(.045*q,ty(1.158)),(.090*q,ty(1.166)),(.130*q,ty(1.200))],2)
        k=(sx-.030); front([(k*q,ty(1.316)),((k-.012)*q,ty(1.27)),((k-.012 if F else k-.016)*q,ty(1.215))],1); front([(k*q,ty(1.316)),((k-.016)*q,ty(1.26)),((k-.018)*q,ty(1.205))],1,True)
        xk=1 if F else 1.2; front([(.046*xk*q,ty(1.093)),(.050*xk*q,ty(1.05)),(.050*xk*q,ty(1.01)),(.062*xk*q,ty(.955)),(.080*q,ty(.90))],1,n=30)
        front([(.150*q if F else .134*q,ty(.918)),(.085*q,ty(.872)),(.014*q,ty(.782))],3); front([(.128*q if F else .125*q,ty(.955)),(.075*q,ty(.885)),(.018*q,ty(.784))],1.2)
        front([(.012*q,ty(.812)),(.05*q,ty(.795)),(.10*q,ty(.800)),(.135*q,ty(.83))],1,True)            # pliegue del gluteo
        front([(.030*q,ty(1.275)),(.040*xk*q,ty(1.20)),(.062*xk*q,ty(1.150)),(.095*xk*q,ty(1.19))],1,True)   # escapula
    for a0,a1 in ((-96,96),): ring(T_,a0,a1,lambda a:ty(1.050+.052*np.cos(a)**2 if abs(a)<np.pi/2 else 1.050),1,n=54)
    ring(T_,-180,180,lambda a:ty(1.020-.012*np.cos(a)),1,n=80)
    ring(T_,-180,180,lambda a:ty(1.352-.012*np.cos(a)),1,n=40,c=(0,-.008),r=.12) if False else None
    # brazos y piernas (en el marco de cada hueso)
    for s_,q in (('L',1),('R',-1)):
        def bl(n,f,a0,a1,yf,w,c=(0,0),N_=30,r=.14): R,tt=W[n+'_'+s_]; ring(lambda P:f(P,q),a0*q,a1*q,yf,w,c,r,N_,R,tt)
        def along(n,f,pts,w,N_=26):
            R,tt=W[n+'_'+s_]; c=crv(pts,N_); P=march(np.c_[c[:,0]*q,c[:,1],np.full(len(c),.16)],[[0,0,-1.]],lambda P:f(P,q)); add(P@R.T+tt,w)
        bl('uarm',m_uarm,-110,200,lambda a:-ua*.34+.010*np.cos(a),1); along('uarm',m_uarm,[(.004,-ua*.10),(.004,-ua*.5),(0,-ua*.99)],1)
        bl('farm',m_fore,-180,180,lambda a:-.004-.016*np.cos(a),1); along('farm',m_fore,[(0,-.002),(.002,-fa*.5),(0,-fa*.97)],1); bl('farm',m_fore,-180,180,lambda a:-fa*.965,1)
        along('thigh',m_thigh,[(.004,-.03),(.006,-th*.25),(.002,-th*.6),(0,-th*.99)],1,40); along('shin',m_shin,[(0,-.012),(.003,-sh*.3),(0,-sh*.95)],1,36)
        along('thigh',m_thigh,[(-.026,-th*.945),(-.021,-th*.985),(-.013,-th*1.01),(.013,-th*1.01),(.021,-th*.985),(.026,-th*.945)],2)
        bl('thigh',m_thigh,-180,-95,lambda a:-th*.985,1); bl('thigh',m_thigh,95,180,lambda a:-th*.985,1)
        bl('shin',m_shin,-180,180,lambda a:-sh*.955-.010*np.cos(a),1)
        R,tt=W['foot_'+s_]                                        # empeine y dedos
        for zz,w,x0,x1 in ((.080,1,-.034,.036),):
            c=crv([(x0*g,zz*g),(0,(zz+.012)*g),(x1*g,(zz-.012)*g)],22); P=np.c_[c[:,0]*q,np.full(22,.04),c[:,1]].astype(f32)
            for _ in range(90): P[:,1]-=np.clip(m_foot(P,q),-.02,.03)*.8
            add(P@R.T+tt,w)
        c=np.linspace(.012,.095,22)*g; P=np.c_[np.full(22,-.003*q),np.full(22,.04),c].astype(f32)
        for _ in range(90): P[:,1]-=np.clip(m_foot(P,q),-.02,.03)*.8
        add(P@R.T+tt,1)
    b64=lambda a:base64.b64encode(a.tobytes()).decode()
    Q=lambda a:np.round(a*16000).astype('<i2')
    print(sex,'v',len(vs),'t',len(fc),'de',full,'alto',round(float(vs[:,1].max()),3))
    return dict(bones={n:dict(parent=b['parent'],pos=[round(float(v),5) for v in b['pos']],q=quat(b['R']),ax=list(b['ax']),len=round(float(b['len']),4)) for n,b in B.items()},names=names,n=len(vs),
        p=b64(Q(vs)),nr=b64(np.round(N*127).astype('i1')),i=b64(fc.astype('<u2')),wi=b64(top.astype('u1')),ww=b64(np.round(tw4*255).astype('u1')),lines=LN,cav=b64(np.round(cav*120).astype('i1')),dz=b64(Q(dz)),hs=hs),head,hs
Y0=lambda v:v[:,1]
def quat(R):
    w=np.sqrt(max(0,1+R[0,0]+R[1,1]+R[2,2]))/2; return [round(float(v),5) for v in((R[2,1]-R[1,2])/(4*w),(R[0,2]-R[2,0])/(4*w),(R[1,0]-R[0,1])/(4*w),w)]
if __name__=='__main__':
    out={}
    for s in('mujer','hombre'): t=time.time(); out[s],_,_=build(s); print(round(time.time()-t,1),'s')
    open(sys.argv[1],'w').write('/* Figura anime de FPSpaint, generada con tools/gen_anime.py */\nwindow.ANIME='+json.dumps(out,separators=(',',':'))+';\n')
