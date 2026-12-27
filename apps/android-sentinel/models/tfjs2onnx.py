import json,sys,base64,numpy as np,onnx
from onnx import helper as h,numpy_helper as nh,TensorProto as T
src,out=sys.argv[1],sys.argv[2]
m=json.load(open(src+'/model.json'));raw=open(src+'/weights.bin','rb').read()
W={};o=0
for g in m['weightsManifest']:
  for w in g['weights']:
    n=int(np.prod(w['shape'])) if w['shape'] else 1;q=w.get('quantization')
    dt=np.dtype({'uint8':'u1','uint16':'<u2','float16':'<f2','float32':'<f4','int32':'<i4'}[(q or w)['dtype']])
    a=np.frombuffer(raw,dt,n,o);o+=n*dt.itemsize
    if q and 'scale' in q: a=a.astype(np.float64)*q['scale']+q['min']
    W[w['name']]=a.reshape(w['shape']).astype(np.int32 if w['dtype']=='int32' else np.float32)
assert o==len(raw),(o,len(raw))
nodes=[];init=[];k=[0]
def nm(p='t'): k[0]+=1; return f'{p}{k[0]}'
def const(a): n=nm('w'); init.append(nh.from_array(np.ascontiguousarray(a),n)); return n
def op(t,ins,**a): n=nm(); nodes.append(h.make_node(t,ins,[n],name=n,**a)); return n
def pads(p,s,kk,d=(1,1)):
  if p=='same' : return dict(auto_pad='SAME_UPPER')
  return dict(auto_pad='VALID')
if 'model_config' in m['modelTopology']:
  L=m['modelTopology']['model_config']['config']['layers'];size=L[0]['config']['batch_input_shape'][1]
  V={}; x0=op('Transpose',['input'],perm=[0,3,1,2])
  def act(x,a):
    return {'linear':lambda:x,'relu':lambda:op('Relu',[x]),'softmax':lambda:op('Softmax',[x],axis=-1)}[a]()
  used=set()
  def w(n,s): used.add(n+'/'+s); return W[n+'/'+s]
  for l in L:
    c=l['config'];n=l['name'];t=l['class_name'];I=[V[i[0]] for i in l['inbound_nodes'][0]] if l['inbound_nodes'] else []
    if t=='InputLayer': V[n]=x0
    elif t in('Conv2D','DepthwiseConv2D'):
      if t=='Conv2D': kern=w(n,'kernel').transpose(3,2,0,1);grp=1
      else: kd=w(n,'depthwise_kernel');grp=kd.shape[2];kern=kd.transpose(2,3,0,1);assert kd.shape[3]==1
      ins=[I[0],const(kern)]+([const(w(n,'bias'))] if c['use_bias'] else [])
      V[n]=act(op('Conv',ins,strides=c['strides'],group=grp,kernel_shape=kern.shape[2:],**pads(c['padding'],0,0)),c['activation'])
    elif t=='BatchNormalization':
      mv=w(n,'moving_mean');vv=w(n,'moving_variance');ga=w(n,'gamma') if c['scale'] else np.ones_like(mv);be=w(n,'beta') if c['center'] else np.zeros_like(mv)
      x=I[0];V[n]=op('BatchNormalization',[x,const(ga),const(be),const(mv),const(vv)],epsilon=float(c['epsilon']))
    elif t=='ReLU': V[n]=op('Clip',[I[0],const(np.float32(0)),const(np.float32(c['max_value']))]) if c.get('max_value') else op('Relu',I)
    elif t=='Activation': V[n]=act(I[0],c['activation'])
    elif t=='Add': V[n]=op('Add',I)
    elif t=='Concatenate': assert c['axis'] in(3,-1); V[n]=op('Concat',I,axis=1)
    elif t=='ZeroPadding2D': (a,b),(d,e)=c['padding'];V[n]=op('Pad',[I[0],const(np.array([0,0,a,d,0,0,b,e],np.int64))])
    elif t in('AveragePooling2D','MaxPooling2D'): V[n]=op('AveragePool' if t[0]=='A' else 'MaxPool',I,kernel_shape=c['pool_size'],strides=c['strides'],**pads(c['padding'],0,0))
    elif t=='Flatten': V[n]=op('Flatten',[op('Transpose',I,perm=[0,2,3,1])])
    elif t=='Dropout': V[n]=I[0]
    elif t=='Dense': V[n]=act(op('Add',[op('MatMul',[I[0],const(w(n,'kernel'))]),const(w(n,'bias'))]),c['activation'])
    else: raise Exception(t)
  last=V[L[-1]['name']]; assert used==set(W),set(W)-used
else:
  size=224;V={};N=m['modelTopology']['node']
  s=lambda v:base64.b64decode(v['s']).decode()
  for n in N:
    t=n['op'];a=n.get('attr',{});i=[x.split(':')[0] for x in n.get('input',[])]
    if t=='Const': V[n['name']]=('c',W[n['name']]);continue
    if t=='Placeholder': V[n['name']]=op('Transpose',['input'],perm=[0,3,1,2]);continue
    g=lambda j:V[i[j]] if isinstance(V[i[j]],str) else const(V[i[j]][1].reshape(1,-1,1,1) if V[i[j]][1].ndim==1 else V[i[j]][1])
    if t in('_FusedConv2D','FusedDepthwiseConv2dNative'):
      kk=V[i[1]][1];dw=t[0]=='F';kern=kk.transpose(2,3,0,1) if dw else kk.transpose(3,2,0,1);grp=kk.shape[2] if dw else 1
      st=[int(x) for x in a['strides']['list']['i'][1:3]];f=[base64.b64decode(x).decode() for x in a['fused_ops']['list']['s']]
      x=op('Conv',[g(0),const(kern),const(V[i[2]][1])],strides=st,group=grp,kernel_shape=kern.shape[2:],**pads(s(a['padding']).lower(),0,0))
      if f[1:]==['Relu6']: x=op('Clip',[x,const(np.float32(0)),const(np.float32(6))])
      else: assert f==['BiasAdd'],f
      V[n['name']]=x
    elif t=='AddV2': V[n['name']]=op('Add',[g(0),g(1)])
    elif t in('Mul','Sub'): V[n['name']]=op(t,[g(0),g(1)])
    elif t=='AvgPool': V[n['name']]=op('AveragePool',[g(0)],kernel_shape=[int(x) for x in a['ksize']['list']['i'][1:3]],strides=[int(x) for x in a['strides']['list']['i'][1:3]],auto_pad='VALID')
    elif t=='Squeeze': V[n['name']]=op('Flatten',[g(0)])
    elif t=='_FusedMatMul': V[n['name']]=op('Add',[op('MatMul',[g(0),const(V[i[1]][1])]),const(V[i[2]][1])])
    elif t=='Softmax': V[n['name']]=op('Softmax',[g(0)],axis=-1)
    elif t=='Identity': V[n['name']]=g(0)
    else: raise Exception(t)
  last=V['Identity']
nodes.append(h.make_node('Identity',[last],['scores']))
gr=h.make_graph(nodes,'nsfw',[h.make_tensor_value_info('input',T.FLOAT,[1,size,size,3])],[h.make_tensor_value_info('scores',T.FLOAT,[1,5])],init)
mod=h.make_model(gr,opset_imports=[h.make_opsetid('',17)]);mod.ir_version=9;onnx.checker.check_model(mod);onnx.save(mod,out);print(out,size)
