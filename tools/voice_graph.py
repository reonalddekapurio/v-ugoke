# adds three inputs to the voice model so that Japanese accents can be given from outside:
#   lift [1,T] natural-log pitch change per sound, want [1,T] wished length per sound in frames of 25 ms (0 = the model decides),
#   tune [3] = [how much of the model's own melody stays, log of the middle pitch, how strongly the wished lengths count (0..1)]
import onnx,sys
from onnx import helper as h, TensorProto as TP
src,dst=sys.argv[1],sys.argv[2]
m=onnx.load(src,load_external_data=False); g=m.graph; N=list(g.node)
g.input.extend([h.make_tensor_value_info('lift',TP.FLOAT,[1,'sequence_length']),h.make_tensor_value_info('want',TP.FLOAT,[1,'sequence_length']),h.make_tensor_value_info('tune',TP.FLOAT,[3])])
C=lambda n,v,t=TP.INT64,d=None: g.initializer.append(h.make_tensor(n,t,d if d is not None else [len(v)],v))
C('v_last',[-1]); C('v_shape',[1,1,-1]); C('v_flat',[1,-1]); C('v_i0',[0]); C('v_i1',[1]); C('v_i2',[2]); C('v_ax',[1],TP.INT64,[]); C('v_zero',[0.0],TP.FLOAT); C('v_pad',[0,1,0,-1]); C('v_tiny',[0.01],TP.FLOAT); C('v_low',[50.0],TP.FLOAT); C('v_one',[1.0],TP.FLOAT)
D='/encoder/Div_output_0'; F='/encoder/Squeeze_output_0'; A='/encoder/Cast_4_output_0'; R='/encoder/Round_output_0'
out=[]
for n in N:
    if n.output and n.output[0]==R: out+=[h.make_node('Gather',['tune','v_i2'],['v_w']),h.make_node('Sub',['v_one','v_w'],['v_iw']),h.make_node('Max',['want','v_tiny'],['v_wm']),h.make_node('Pow',['v_wm','v_w'],['v_p1']),h.make_node('Pow',[D,'v_iw'],['v_p2']),h.make_node('Mul',['v_p1','v_p2'],['v_mix']),
          h.make_node('Greater',['want','v_tiny'],['v_g']),h.make_node('Where',['v_g','v_mix',D],['v_m1']),h.make_node('Max',['v_m1','v_one'],['v_m2']),   # rounded as a running total, so that the rhythm does not drift
          h.make_node('CumSum',['v_m2','v_ax'],['v_cs']),h.make_node('Round',['v_cs'],['v_cr']),h.make_node('Pad',['v_cr','v_pad'],['v_cp']),h.make_node('Sub',['v_cr','v_cp'],['v_dd']),
          h.make_node('Greater',['v_w','v_zero'],['v_on']),h.make_node('Where',['v_on','v_dd',D],['v_dur'])]; n.input[0]='v_dur'
    if n.output and n.output[0]=='/encoder/Reshape_output_0':
        n.input[0]='v_f0'
        out+= [h.make_node('MatMul',['lift',A],['v_a']),h.make_node('Unsqueeze',['v_a','v_last'],['v_b']),h.make_node('Concat',['v_b','v_b'],['v_c'],axis=2),h.make_node('Reshape',['v_c','v_shape'],['v_d']),
          h.make_node('AveragePool',['v_d'],['v_e'],kernel_shape=[7],pads=[3,3],strides=[1],count_include_pad=0),h.make_node('Reshape',['v_e','v_flat'],['v_l']),
          h.make_node('Gather',['tune','v_i0'],['v_keep']),h.make_node('Gather',['tune','v_i1'],['v_mid']),
          h.make_node('Max',[F,'v_one'],['v_m']),h.make_node('Log',['v_m'],['v_lg']),h.make_node('Sub',['v_lg','v_mid'],['v_s']),h.make_node('Mul',['v_s','v_keep'],['v_t']),h.make_node('Add',['v_t','v_mid'],['v_u']),h.make_node('Add',['v_u','v_l'],['v_ww']),h.make_node('Exp',['v_ww'],['v_x']),
          h.make_node('Greater',[F,'v_low'],['v_y']),h.make_node('Where',['v_y','v_x',F],['v_f0'])]
    out.append(n)
del g.node[:]; g.node.extend(out)
if len(sys.argv)>3: # for experiments: show timing and pitch
    g.output.extend([h.make_tensor_value_info('/encoder/Gather_output_0',TP.INT64,None),h.make_tensor_value_info(F,TP.FLOAT,None),h.make_tensor_value_info('v_f0',TP.FLOAT,None)])
onnx.save(m,dst); print(len(g.node))
