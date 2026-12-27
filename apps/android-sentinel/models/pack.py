# Folds batch-norm into the convolutions, then stores weights as 8-bit. Same graph, a quarter of the size.
import sys,numpy as np,onnx
from onnx import helper as h,numpy_helper as nh
def fold(m):
  g=m.graph;W={i.name:nh.to_array(i) for i in g.initializer};use={}
  for n in g.node:
    for i in n.input: use.setdefault(i,[]).append(n)
  dead=[]
  for c in list(g.node):
    if c.op_type!='Conv': continue
    w=W[c.input[1]].copy();b=W[c.input[2]].copy() if len(c.input)>2 else np.zeros(w.shape[0],np.float32);o=c.output[0];ch=False
    while len(use.get(o,[]))==1:
      n=use[o][0]
      if n.op_type=='BatchNormalization':
        s,be,me,va=[W[x] for x in n.input[1:]];e=[a.f for a in n.attribute if a.name=='epsilon'][0];k=s/np.sqrt(va+e);w*=k.reshape(-1,1,1,1);b=(b-me)*k+be
      elif n.op_type in('Mul','Add') and n.input[1] in W and W[n.input[1]].shape==(1,w.shape[0],1,1):
        v=W[n.input[1]].ravel()
        if n.op_type=='Mul': w*=v.reshape(-1,1,1,1);b*=v
        else: b=b+v
      else: break
      o=n.output[0];dead.append(n);ch=True
    if ch:
      W[c.input[1]+'f']=w.astype(np.float32);W[c.input[1]+'b']=b.astype(np.float32);i=[c.input[0],c.input[1]+'f',c.input[1]+'b'];del c.input[:];c.input.extend(i);c.output[0]=o
  for n in dead: g.node.remove(n)
  used={i for n in g.node for i in n.input};del g.initializer[:];g.initializer.extend(nh.from_array(np.ascontiguousarray(a),k) for k,a in W.items() if k in used);return m
def quant(m):
  g=m.graph;new=[];ini=[]
  for t in g.initializer:
    a=nh.to_array(t)
    if a.dtype!=np.float32 or a.size<2000: ini.append(t);continue
    conv=a.ndim==4;ax=0 if conv else a.ndim-1
    r=np.moveaxis(a,ax,0).reshape(a.shape[ax],-1);s=(np.abs(r).max(1)/127).astype(np.float32);s[s==0]=1
    q=np.clip(np.round(r/s[:,None]),-127,127).astype(np.int8);q=np.moveaxis(q.reshape(np.moveaxis(a,ax,0).shape),0,ax)
    ini+= [nh.from_array(np.ascontiguousarray(q),t.name+'_q'),nh.from_array(s,t.name+'_s')]
    new.append(h.make_node('DequantizeLinear',[t.name+'_q',t.name+'_s'],[t.name],axis=ax))
  del g.initializer[:];g.initializer.extend(ini);old=list(g.node);del g.node[:];g.node.extend(new+old);return m
m=quant(fold(onnx.load(sys.argv[1])));onnx.checker.check_model(m);onnx.save(m,sys.argv[2])
