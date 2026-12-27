import numpy as np,re,onnx,struct
from onnx import helper as h,numpy_helper as nh,TensorProto as T
import sys
D=sys.argv[1]+'/nsfw_model/'
def fields(b):
  i=0
  def vi():
    nonlocal i;r=s=0
    while 1:
      c=b[i];i+=1;r|=(c&127)<<s;s+=7
      if c<128:return r
  while i<len(b):
    t=vi();f,w=t>>3,t&7
    if w==0:v=vi()
    elif w==1:v=b[i:i+8];i+=8
    elif w==2:n=vi();v=b[i:i+n];i+=n
    elif w==5:v=b[i:i+4];i+=4
    yield f,w,v
def varints(b):
  r=s=0;o=[]
  for c in b:
    r|=(c&127)<<s;s+=7
    if c<128:o.append(r);r=s=0
  return o
W={}
for f,w,v in fields(open(D+'resnet_50_1by2_nsfw.caffemodel','rb').read()):
  if f==100:
    name=None;bl=[]
    for a,_,x in fields(v):
      if a==1:name=x.decode()
      if a==7:
        dat=[];sh=None
        for c,ww,y in fields(x):
          if c==5:dat.append(np.frombuffer(y,'<f4'))
          if c==7:sh=[q for d,_,e in fields(y) if d==1 for q in (varints(e) if isinstance(e,bytes) else [e])]
        bl.append(np.concatenate(dat).reshape(sh))
    W[name]=bl
txt=open(D+'deploy.prototxt').read()
def parse(t):
  tok=re.findall(r'"[^"]*"|[{}:]|[^\s{}:"]+',re.sub(r'#.*','',t));p=0
  def blk():
    nonlocal p;d={}
    while p<len(tok) and tok[p]!='}':
      k=tok[p];p+=1
      if tok[p]==':':p+=1
      if tok[p]=='{':p+=1;v=blk();p+=1
      else:v=tok[p].strip('"');p+=1
      d.setdefault(k,[]).append(v)
    return d
  return blk()
net=parse(txt);nodes=[];init=[];cur={};k=0
def op(t,i,**a):
  global k;k+=1;n=f't{k}';nodes.append(h.make_node(t,i,[n],name=n,**a));return n
def const(a):
  global k;k+=1;n=f'w{k}';init.append(nh.from_array(np.ascontiguousarray(a),n));return n
# input: RGB 0..1 NHWC 224 -> BGR 0..255 minus mean
x=op('Mul',['input',const(np.float32(255))]);x=op('Gather',[x,const(np.array([2,1,0]))],axis=3);x=op('Sub',[x,const(np.array([104,117,123],np.float32))]);cur['data']=op('Transpose',[x],perm=[0,3,1,2])
for l in net['layer']:
  t=l['type'][0];n=l['name'][0];B=[cur[b] for b in l.get('bottom',[])];g=lambda d,q,z:int(d.get(q,[z])[0])
  if t=='Input':continue
  if t=='Convolution':
    c=l['convolution_param'][0];p=g(c,'pad',0);s=g(c,'stride',1);y=op('Conv',B+[const(a) for a in W[n]],strides=[s,s],pads=[p]*4,kernel_shape=W[n][0].shape[2:])
  elif t=='BatchNorm':
    m,v,f=W[n];f=float(f.ravel()[0]);f=1/f if f else 0;sc=lambda a:a.ravel()*np.float32(f);last=(sc(m),sc(v));o=np.ones_like(last[0]);y=op('BatchNormalization',B+[const(o),const(o*0),const(last[0]),const(last[1])],epsilon=float(l.get('batch_norm_param',[{}])[0].get('eps',['1e-5'])[0]))
  elif t=='Scale':y=op('Add',[op('Mul',B+[const(W[n][0].reshape(1,-1,1,1))]),const(W[n][1].reshape(1,-1,1,1))])
  elif t=='ReLU':y=op('Relu',B)
  elif t=='Pooling':
    c=l['pooling_param'][0];kk=g(c,'kernel_size',1);s=g(c,'stride',1);p=g(c,'pad',0);y=op('MaxPool' if c['pool'][0]=='MAX' else 'AveragePool',B,kernel_shape=[kk]*2,strides=[s]*2,pads=[p]*4,ceil_mode=1)
  elif t=='Eltwise':y=op('Add',B)
  elif t=='InnerProduct':y=op('Gemm',[op('Flatten',B)]+[const(a) for a in W[n]],transB=1)
  elif t=='Softmax':y=op('Softmax',B,axis=-1)
  else:raise Exception(t)
  cur[l['top'][0]]=y
nodes.append(h.make_node('Identity',[y],['scores']))
m=h.make_model(h.make_graph(nodes,'open_nsfw',[h.make_tensor_value_info('input',T.FLOAT,[1,224,224,3])],[h.make_tensor_value_info('scores',T.FLOAT,[1,2])],init),opset_imports=[h.make_opsetid('',17)]);m.ir_version=9
onnx.checker.check_model(m);onnx.save(m,sys.argv[2]);print('ok',net['layer'][-1])
