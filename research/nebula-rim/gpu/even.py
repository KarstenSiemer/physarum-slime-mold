import subprocess,numpy as np,sys
w,h=480,270
p=subprocess.run(['ffmpeg','-v','error','-i',sys.argv[1],'-vf',f'scale={w}:{h}:flags=area','-f','rawvideo','-pix_fmt','gray','-'],capture_output=True).stdout
a=np.frombuffer(p,np.uint8).reshape(-1,h,w).astype(float)
d=np.abs(np.diff(a,axis=0)).mean((1,2)); r=d[1:-1]/np.maximum(.05,(d[:-2]+d[2:])/2)
print('mean change',d.mean().round(2),'max',d.max().round(2),'at',(d.argmax()/60).round(2),'s; a picture against its neighbours: max',r[60:-60].max().round(2),'at',((60+r[60:-60].argmax())/60).round(2),'p99',np.percentile(r[60:-60],99).round(2))
b=[ (a[int(s*60)]<30).mean().round(2) for s in range(1,40,3)]; print('dark',b)
