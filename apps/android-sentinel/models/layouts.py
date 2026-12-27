# The screens a man sees pictures on, drawn from ordinary pictures: chats, a photo opened, a gallery, video.
#
# Drawn at three times the size and made small the way the phone does it, so that a
# hairline between two pictures is as blurred here as it is there.
import random
from PIL import Image,ImageDraw,ImageFont,ImageEnhance
W,H,K=448,970,3
def font(n,b=False): return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if b else '')+'.ttf',n*K)
F,FB,FS=font(13),font(13,True),font(9)
WORDS='the a we today morning really good one look at this from my walk home was great see you there and more to come soon with friends in town new photo of what a day'.split()
def cover(im,w,h):
  k=max(w/im.width,h/im.height);j=im.resize((max(w,round(im.width*k)),max(h,round(im.height*k))),Image.BILINEAR);x=(j.width-w)//2;y=(j.height-h)//2;return j.crop((x,y,x+w,y+h))
def small(s,size=(W,H)): return s.resize(size,Image.BOX)
def rounded(s,im,x,y,r):
  m=Image.new('L',im.size,0);ImageDraw.Draw(m).rounded_rectangle((0,0,im.width-1,im.height-1),r*K,fill=255);s.paste(im,(x,y),m)
def wallpaper(r,kind):
  """A chat's background: faint line drawings on one colour, or on a slow change of colours."""
  w,h=W*K,H*K
  if kind=='whatsapp': bg,ink=r.choice([((239,234,226),(226,219,208)),((11,20,26),(24,34,41))]);s=Image.new('RGB',(w,h),bg)
  else:
    a,b,ink=r.choice([((219,221,187),(107,165,135),(140,180,140)),((14,22,33),(30,44,62),(38,52,70)),((160,190,225),(200,160,200),(170,170,205))])
    s=Image.new('RGB',(2,2));s.putpixel((0,0),a);s.putpixel((1,1),b);m=tuple((p+q)//2 for p,q in zip(a,b));s.putpixel((1,0),m);s.putpixel((0,1),b);s=s.resize((w,h),Image.BICUBIC)
  d=ImageDraw.Draw(s)
  for y in range(0,h,34*K):
    for x in range(0,w,34*K):
      a,b=x+r.randrange(10)*K,y+r.randrange(10)*K;n=r.randrange(12,22)*K
      [lambda:d.ellipse((a,b,a+n,b+n),outline=ink,width=K),lambda:d.rectangle((a,b,a+n,b+n),outline=ink,width=K),lambda:d.arc((a,b,a+n,b+n),0,240,fill=ink,width=K),lambda:d.line((a,b,a+n,b+n),fill=ink,width=K)][r.randrange(4)]()
  return s,sum(s.getpixel((9,9)))<300
def chat(ims,r,kind='whatsapp'):
  s,dark=wallpaper(r,kind);d=ImageDraw.Draw(s);fg=(233,237,239) if dark else (17,27,33);mut=(140,150,155)
  y=(66-r.randrange(90))*K;ims=list(ims)
  while y<H*K and ims:
    out=r.random()<.5;bub=((0,92,75) if out else (32,44,51)) if dark else ((217,253,211) if out else (255,255,255))
    if r.random()<.45:
      n=r.randrange(1,4);w=r.randrange(150,300)*K;h=(n*18+22)*K;x=(W-10)*K-w if out else 10*K
      d.rounded_rectangle((x,y,x+w,y+h),8*K,fill=bub)
      for i in range(n): d.text((x+9*K,y+(6+i*18)*K),' '.join(r.choice(WORDS) for _ in range(6))[:w//(8*K)],font=F,fill=fg)
      d.text((x+w-38*K,y+h-15*K),'21:4'+str(r.randrange(9)),font=FS,fill=mut);y+=h+8*K;continue
    n=4 if len(ims)>=4 and r.random()<.2 else 1;pad=3 if kind=='whatsapp' else 1;w=r.randrange(250,300)*K;t=ims[:n];ims=ims[n:]
    if n==1: ph=round(w*min(max(t[0].height/t[0].width,.56),1.33));c=cover(t[0],w,ph)
    else:
      ph=w;c=Image.new('RGB',(w,w),bub);q=(w-2*K)//2
      for i,im in enumerate(t): c.paste(cover(im,q,q),((i%2)*(q+2*K),(i//2)*(q+2*K)))
    cap=r.random()<.3;h=ph+2*pad*K+(24*K if cap else 0);x=(W-10)*K-w-2*pad*K if out else 10*K
    d.rounded_rectangle((x,y,x+w+2*pad*K,y+h),9*K,fill=bub);rounded(s,c,x+pad*K,y+pad*K,7)
    if cap: d.text((x+9*K,y+ph+6*K),' '.join(r.choice(WORDS) for _ in range(5)),font=F,fill=fg)
    d.text((x+w-34*K,y+h-(16 if not cap else 14)*K),'21:4'+str(r.randrange(9)),font=FS,fill=(255,255,255) if not cap else mut);y+=h+8*K
  bar=(32,44,51) if dark else (255,255,255)
  d.rectangle((0,0,W*K,64*K),fill=bar);d.ellipse((44*K,26*K,76*K,58*K),fill=mut);d.text((86*K,32*K),'Name '+str(r.randrange(99)),font=FB,fill=fg)
  d.rounded_rectangle((8*K,(H-54)*K,(W-62)*K,(H-12)*K),20*K,fill=bar);d.ellipse(((W-54)*K,(H-54)*K,(W-12)*K,(H-12)*K),fill=(0,168,132))
  return small(s)
def viewer(im,r):
  """Opened by itself. Bars over it when it has just been tapped."""
  s=Image.new('RGB',(W*K,H*K));h=min(H*K,im.height*W*K//im.width);s.paste(im.resize((W*K,h),Image.BILINEAR),(0,(H*K-h)//2))
  if r.random()<.5:
    d=ImageDraw.Draw(s);d.text((60*K,34*K),'Name '+str(r.randrange(99)),font=FB,fill=(255,255,255));d.text((60*K,52*K),'Today, 21:41',font=FS,fill=(200,200,200))
    if r.random()<.5: d.text((40*K,(H-80)*K),' '.join(r.choice(WORDS) for _ in range(6)),font=F,fill=(255,255,255))
  return small(s)
def gallery(ims,r,columns=None):
  n=columns or r.choice([3,3,4,4,5]);bg=r.choice([(0,0,0),(255,255,255)]);gap=r.choice([2,3,4,6]);s=Image.new('RGB',(W*K,H*K),bg);d=ImageDraw.Draw(s);fg=tuple(255-v for v in bg)
  c=(W*K-gap*(n-1))//n;y=96*K-r.randrange(0,c);i=0
  while y<H*K:
    if r.random()<.15: d.text((14*K,y+12*K),r.choice(['Today','Yesterday','24 December']),font=FB,fill=fg);y+=44*K
    for x in range(n): s.paste(cover(ims[i%len(ims)],c,c),(x*(c+gap),y));i+=1
    y+=c+gap
  d.rectangle((0,0,W*K,92*K),fill=bg);d.text((18*K,46*K),'Gallery',font=font(22),fill=fg)
  if r.random()<.6: d.rectangle((0,(H-70)*K,W*K,H*K),fill=bg);[d.text(((40+i*140)*K,(H-46)*K),t,font=F,fill=fg) for i,t in enumerate(('Pictures','Albums','Stories'))]
  return small(s)
def video(im,r,how=None):
  """One moment of it: upright with black above and below, turned sideways, dark, or with the controls on it."""
  how=how or r.choice(['across','sideways','tall']);im=ImageEnhance.Brightness(im).enhance(r.choice([1,1,.6,.35]))
  w,h=(H,W) if how=='sideways' else (W,H);s=Image.new('RGB',(w*K,h*K))
  if how=='across': v=cover(im,w*K,w*K*9//16)
  elif how=='tall': v=cover(im,w*K,h*K)
  else: v=cover(im,h*K*16//9,h*K)
  s.paste(v,((s.width-v.width)//2,(s.height-v.height)//2))
  if r.random()<.4:
    d=ImageDraw.Draw(s);x,y=s.width//2,s.height//2;d.ellipse((x-30*K,y-30*K,x+30*K,y+30*K),outline=(255,255,255),width=3*K);d.polygon((x-9*K,y-14*K,x-9*K,y+14*K,x+16*K,y),fill=(255,255,255))
    d.line((30*K,s.height-50*K,s.width-30*K,s.height-50*K),fill=(180,180,180),width=2*K);d.text((30*K,s.height-40*K),'0:41',font=FS,fill=(255,255,255))
  return small(s,(w,h))
