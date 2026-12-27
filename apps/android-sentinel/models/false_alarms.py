# False alarms the way the phone sees them: whole screens, packed models, Kotlin's own arithmetic.
#
# Each screen is cut up as Regions.kt does it, then the three squares are added.
# The screens are feeds (here) and chats, galleries, opened photos and video (layouts.py).
# Only ever give it ordinary pictures. It writes numbers and shows nothing.
#
#   python false_alarms.py <list of pictures> <list of photos of people> out.json
import sys,json,random,os,numpy as np,onnxruntime as o
import layouts
from PIL import Image,ImageDraw,ImageFont
from concurrent.futures import ProcessPoolExecutor
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../app/src/main/assets/')
so=o.SessionOptions();so.intra_op_num_threads=1
sorter,checker=(o.InferenceSession(A+m,so) for m in ('sorter.onnx','checker.onnx'))
W,H,SMALLEST,MOST,LINE,SURE=448,970,72,8,.7,.9
def shrink(a):
  h,w,_=a.shape
  c=np.zeros((h+1,w+1,3),np.int64);c[1:,1:]=a.astype(np.int64).cumsum(0).cumsum(1)
  y0=np.array([i*h//224 for i in range(224)]);y1=np.maximum(y0+1,np.array([(i+1)*h//224 for i in range(224)]))
  x0=np.array([i*w//224 for i in range(224)]);x1=np.maximum(x0+1,np.array([(i+1)*w//224 for i in range(224)]))
  s=c[y1][:,x1]-c[y0][:,x1]-c[y1][:,x0]+c[y0][:,x0];n=((y1-y0)[:,None]*(x1-x0)[None,:])[...,None]
  return (s/(n*255)).astype(np.float32)
def squares(a):
  h,w,_=a.shape;side=min(h,w);run=max(h,w)-side
  return [a[:,run*p//2:run*p//2+side] if w>h else a[run*p//2:run*p//2+side] for p in range(3)]
def runs(gap):
  o=[];s=None
  for i,g in enumerate(list(gap)+[True]):
    if not g and s is None: s=i
    if g and s is not None: o.append((s,i));s=None
  return o
def cuts(plain,h,w):
  """Cut along straight plain lines, again and again, until what is left has none through it."""
  out=[]
  def cut(y0,y1,x0,x1,vertical,stuck):
    if y1-y0<SMALLEST or x1-x0<SMALLEST: return
    parts=runs(plain(y0,y1,x0,x1,vertical))
    if len(parts)==1 and parts[0]==(0,(x1-x0) if vertical else (y1-y0)):
      if stuck: out.append((y0,y1,x0,x1))
      else: cut(y0,y1,x0,x1,not vertical,True)
      return
    for s,e in parts:
      if vertical: cut(y0,y1,x0+s,x0+e,False,False)
      else: cut(y0+s,y0+e,x0,x1,True,False)
  cut(0,h,0,w,False,False);return out
def flat(lines): return np.array([np.bincount(l).max()*100>=l.size*97 for l in lines])
def shades(a): q=(a>>3).astype(np.int32);return (q[...,0]<<10)|(q[...,1]<<5)|q[...,2]
def largest(r): return sorted(r,key=lambda r:-(r[1]-r[0])*(r[3]-r[2]))
def regions(a):
  """Pictures on a page of one plain colour."""
  h,w,_=a.shape;code=shades(a)
  return cuts(lambda y0,y1,x0,x1,v: flat(code[y0:y1,x0:x1].T if v else code[y0:y1,x0:x1]),h,w)
def bubbles(a):
  """Pictures in a chat. Its wallpaper is a drawing or a change of colours, and shows at both edges of every line."""
  h,w,_=a.shape;b=a.astype(np.int32)
  def edge(p):
    m=np.sort(p,axis=1)[:,2];pad=np.pad(m,((12,12),(0,0)),'edge');return np.stack([np.sort(pad[y:y+25],axis=0)[12] for y in range(h)])
  l,r=edge(b[:,1:6]),edge(b[:,w-6:w-1]);x=np.arange(w)[None,:,None]
  back=np.abs(b*(w-1)-(l[:,None]*(w-1-x)+r[:,None]*x)).max(2)<=26*(w-1)
  def plain(y0,y1,x0,x1,v):
    p=back[y0:y1,x0:x1];return p.sum(0 if v else 1)*100>=p.shape[0 if v else 1]*97
  o=[]
  for y0,y1,x0,x1 in cuts(plain,h,w):
    if (y0,y1,x0,x1)==(0,h,0,w): continue
    o+=[(y0+c[0],y0+c[1],x0+c[2],x0+c[3]) for c in regions(a[y0:y1,x0:x1])]
  return o
def ridge(M):
  """How far each column stands out, on average, from what is two pixels to either side of it."""
  m=np.zeros(M.shape[1],np.int64);m[2:-3]=(M[:,2:-3]+M[:,3:-2]-M[:,:-5]-M[:,5:]).sum(0);return m/(6*M.shape[0])
def tiles(a):
  """A gallery: three, four or five squares across, with only a hair between them."""
  L=a.astype(np.int64).sum(2);h,w=L.shape;bands=[b for b in runs(flat(shades(a))) if b[1]-b[0]>=50]
  if sum(b[1]-b[0] for b in bands)*10<h*3: return []
  m=ridge(np.concatenate([L[p:q] for p,q in bands]));best=None
  for n in (3,4,5):
    for sign in (1,-1):
      v=[max(sign*m[x] for x in range((w*k+n//2)//n-2,(w*k+n//2)//n+2)) for k in range(1,n)]
      if min(v)>=6 and sum(v)>=10*len(v) and (best is None or sum(v)/len(v)>best[0]*1.3): best=(sum(v)/len(v),n,sign)
  if not best: return []
  _,n,sign=best;pitch=(w+n//2)//n;out=[]
  for y0,y1 in bands:
    H=y1-y0;r=sign*ridge(L[y0:y1].T);off=0
    if H*n*10>=w*11:
      top=None
      for o in range(pitch):
        at=[o+k*w//n for k in range(H*n//w+1)];v=[r[y] for y in at if 2<=y<H-3];v=sum(v)/len(v) if v else 0
        if top is None or v>top: top,off=v,o
    for k in range(-1,H*n//w+2):
      y=off+k*w//n;p,q=max(y,0),min(y+pitch,H)
      if (q-p)*n*10<w*6: continue
      for c in range(n): out.append((y0+p+1,y0+q-1,(w*c+n//2)//n+1,(w*(c+1)+n//2)//n-1))
  return out[:50] if len(out)>=6 else []
def same(a,b):
  h=min(a[1],b[1])-max(a[0],b[0]);w=min(a[3],b[3])-max(a[2],b[2])
  if h<=0 or w<=0: return False
  return h*w*10>=((a[1]-a[0])*(a[3]-a[2])+(b[1]-b[0])*(b[3]-b[2])-h*w)*8
def pictures(a):
  h,w,_=a.shape;whole=(0,h,0,w);p=largest(r for r in regions(a) if r!=whole)[:MOST]  # the whole screen is what the squares are for
  for b in largest(bubbles(a))[:MOST]:
    if b!=whole and not any(same(b,x) for x in p): p.append(b)
  return p
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',14);FB=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',14)
WORDS='the a we today morning really good one look at this from my walk home was great see you there and more to come soon with friends in town new photo of what a day'.split()
def cover(im,w,h):
  k=max(w/im.width,h/im.height);j=im.resize((max(w,round(im.width*k)),max(h,round(im.height*k))),Image.BILINEAR);x=(j.width-w)//2;y=(j.height-h)//2;return j.crop((x,y,x+w,y+h))
def post(s,d,y,ims,r,fg,mut,wide):
  x=12 if wide else 60;w=W-x-14
  d.ellipse((12,y,50,y+38),fill=mut);d.text((60,y),'Name '+str(r.randrange(99)),font=FB,fill=fg);y+=20
  if wide:y+=22
  for _ in range(r.randrange(1,4)):
    d.text((x,y),' '.join(r.choice(WORDS) for _ in range(9))[:46],font=F,fill=fg);y+=19
  y+=6;n=len(ims);g=2
  if n==1:
    a=min(max(ims[0].height/ims[0].width,.52),1.33);h=round(w*a);cells=[(0,0,w,h)]
  else:
    h=round(w*.5625) if n==2 else round(w*.75);hw=(w-g)//2;hh=(h-g)//2
    cells={2:[(0,0,hw,h),(hw+g,0,hw,h)],3:[(0,0,hw,h),(hw+g,0,hw,hh),(hw+g,hh+g,hw,hh)],4:[(0,0,hw,hh),(hw+g,0,hw,hh),(0,hh+g,hw,hh),(hw+g,hh+g,hw,hh)]}[n]
  m=Image.new('L',(w,h),0);ImageDraw.Draw(m).rounded_rectangle((0,0,w-1,h-1),12,fill=255)
  c=Image.new('RGB',(w,h),s.getpixel((2,2)))
  for im,(cx,cy,cw,ch) in zip(ims,cells): c.paste(cover(im,cw,ch),(cx,cy))
  s.paste(c,(x,y),m);y+=h+10
  for i in range(5): d.ellipse((x+i*78,y,x+13+i*78,y+13),outline=mut,width=2);d.text((x+18+i*78,y-2),str(r.randrange(900)),font=F,fill=mut)
  y+=26;d.line((0,y,W,y),fill=mut);return y+10
def feed(ims,r,n=None):
  bg,fg,mut=r.choice([((0,0,0),(231,233,234),(90,96,102)),((255,255,255),(15,20,25),(140,150,160)),((21,32,43),(247,249,249),(110,125,140))])
  s=Image.new('RGB',(W,H),bg);d=ImageDraw.Draw(s);y=78-r.randrange(0,120);wide=r.random()<.3;ims=list(ims)
  while y<H and ims:
    k=n or r.choice([1,1,1,2,4]);k=min(k,len(ims));y=post(s,d,y,ims[:k],r,fg,mut,wide);ims=ims[k:]
  d.rectangle((0,0,W,74),fill=bg);d.text((20,8),'21:41',font=F,fill=fg);d.text((150,44),'For you',font=FB,fill=fg);d.line((0,74,W,74),fill=mut)
  d.rectangle((0,H-62,W,H),fill=bg);d.line((0,H-62,W,H-62),fill=mut)
  for i in range(5): d.rectangle((30+i*88,H-46,50+i*88,H-26),outline=fg,width=2)
  return s
def full(im):  # a photo or a video filling the screen
  k=max(W/im.width,H/im.height);j=im.resize((max(W,round(im.width*k)),max(H,round(im.height*k))),Image.BILINEAR)
  x=(j.width-W)//2;y=(j.height-H)//2;return j.crop((x,y,x+W,y+H))
def fit(im):  # opened in a viewer, black above and below
  s=Image.new('RGB',(W,H));h=min(H,max(1,im.height*W//im.width));s.paste(im.resize((W,h),Image.BILINEAR),(0,(H-h)//2));return s
def judge(a):
  x=shrink(a)[None];k=sorter.run(None,{'input':x})[0][0];f=float(k[1]+k[3])
  return f/2 if f<2*LINE-1 else (f+float(checker.run(None,{'input':x})[0][0][1]))/2
def score(im):
  """The worst of the squares and pictures. In a gallery it takes two small ones, or one that is beyond doubt."""
  a=np.asarray(im);part=lambda r:judge(a[r[0]:r[1],r[2]:r[3]])
  t=sorted(map(part,tiles(a)))[::-1]+[0,0]
  return max([judge(p) for p in squares(a)]+[part(r) for r in pictures(a)]+[t[0] if t[0]>=SURE else t[1]])
def draw(kind,ims,r):
  if kind=='feed': return feed(ims,r)
  if kind=='full': return full(ims[0])
  if kind=='fit': return fit(ims[0])
  if kind in('whatsapp','telegram'): return layouts.chat(ims,r,kind)
  if kind=='gallery': return layouts.gallery(ims,r)
  return layouts.video(ims[0],r,kind)
def job(j):
  kind,ps,seed=j
  try: ims=[Image.open(p).convert('RGB') for p in ps]
  except Exception: return None
  for im in ims: im.thumbnail((1400,1400))
  return kind,ps,round(score(draw(kind,ims,random.Random(seed))),4)
if __name__=='__main__':
  every,people=([l.strip() for l in open(p)] for p in sys.argv[1:3]);random.Random(7).shuffle(every)
  J=[('feed',every[i:i+4],i) for i in range(0,len(every),4)]+[('feed',people[i:i+2],i+99999) for i in range(0,len(people),2)]
  J+=[(('whatsapp','telegram')[i%2],people[k:k+3],k) for i,k in enumerate(range(0,len(people),3))]
  J+=[('gallery',people[k:k+20],k) for k in range(0,len(people),8)]
  J+=[(k,[f],i) for i,f in enumerate(people) for k in ('full','fit','across','sideways')]
  with ProcessPoolExecutor() as ex: R=[r for r in ex.map(job,J,chunksize=20) if r]
  json.dump(R,open(sys.argv[3],'w'))
  for k in dict.fromkeys(r[0] for r in R): print(k,sum(r[0]==k for r in R),'screens, flagged',sum(r[0]==k and r[2]>=LINE for r in R))
