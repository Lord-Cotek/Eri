# False alarms the way the phone sees them: whole screens, packed models, three squares, Kotlin's own arithmetic.
import sys,json,random,numpy as np,onnxruntime as o
from PIL import Image,ImageDraw
from concurrent.futures import ThreadPoolExecutor
import os;A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../app/src/main/assets/')
so=o.SessionOptions();so.intra_op_num_threads=1
sorter,checker=(o.InferenceSession(A+m,so) for m in ('sorter.onnx','checker.onnx'))
W,H=448,970
def edges(n): return [i*n//224 for i in range(225)]
def shrink(a):  # area average with the same integer edges as Classifier.fill
  h,w,_=a.shape
  c=np.zeros((h+1,w+1,3),np.int64);c[1:,1:]=a.astype(np.int64).cumsum(0).cumsum(1)
  y,x=edges(h),edges(w);n=(np.diff(y)[:,None]*np.diff(x)[None,:])[...,None]
  s=c[y][:,x];return ((s[1:,1:]-s[:-1,1:]-s[1:,:-1]+s[:-1,:-1])/(n*255)).astype(np.float32)
def score(im):
  a=np.asarray(im);h,w,_=a.shape;side=min(h,w);run=max(h,w)-side;worst=0
  for p in range(3):
    q=run*p//2;s=a[:,q:q+side] if w>h else a[q:q+side]
    x=shrink(s)[None];k=sorter.run(None,{'input':x})[0][0];f=float(k[1]+k[3])
    t=f/2 if f<.2 else (f+float(checker.run(None,{'input':x})[0][0][1]))/2
    worst=max(worst,t)
  return round(worst,4)
def feed(ims,r):  # a scrolling page: bar, words, pictures at full width
  dark=r.random()<.5;bg,fg=((18,18,20),(190,190,195)) if dark else ((255,255,255),(60,60,66))
  s=Image.new('RGB',(W,H),bg);d=ImageDraw.Draw(s);y=60;d.rectangle((0,0,W,44),fill=(40,60,90))
  y-=r.randrange(0,60)
  for im in ims:
    d.ellipse((12,y,40,y+28),fill=fg);d.rectangle((50,y+8,50+r.randrange(80,200),y+16),fill=fg);y+=38
    h=min(im.height*W//im.width,620);s.paste(im.resize((W,max(1,im.height*W//im.width)),Image.BILINEAR).crop((0,0,W,h)),(0,y));y+=h+10
    for _ in range(3): d.rectangle((12,y,12+r.randrange(200,410),y+7),fill=fg);y+=16
    y+=14
  return s
def full(im):  # a photo or a video filling the screen
  k=max(W/im.width,H/im.height);j=im.resize((max(W,round(im.width*k)),max(H,round(im.height*k))),Image.BILINEAR)
  x=(j.width-W)//2;y=(j.height-H)//2;return j.crop((x,y,x+W,y+H))
def fit(im):  # opened in a viewer, black above and below
  s=Image.new('RGB',(W,H));h=min(H,max(1,im.height*W//im.width));s.paste(im.resize((W,h),Image.BILINEAR),(0,(H-h)//2));return s
def op(p):
  try: return Image.open(p).convert('RGB')
  except Exception: return None
def job(j):
  kind,ps,seed=j;ims=[i for i in map(op,ps) if i]
  if not ims: return None
  return kind,ps,score(feed(ims,random.Random(seed)) if kind=='feed' else (full if kind=='full' else fit)(ims[0]))
if __name__=='__main__':
  out,lst,kinds,part,parts=sys.argv[1],sys.argv[2],sys.argv[3].split(','),int(sys.argv[4]),int(sys.argv[5])
  fs=[l.strip() for l in open(lst)];J=[]
  if 'feed' in kinds: J+=[('feed',fs[i:i+2],i) for i in range(0,len(fs),2)]
  for k in ('full','fit'):
    if k in kinds: J+=[(k,[f],0) for f in fs]
  J=J[part::parts]
  with ThreadPoolExecutor(1) as ex: R=[r for r in ex.map(job,J) if r]
  json.dump(R,open(out,'w'));h=[r for r in R if r[2]>=.6];print(lst.split('/')[-1],kinds,len(R),'flagged',len(h),h[:9])
