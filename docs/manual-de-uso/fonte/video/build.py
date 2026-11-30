import json, subprocess, re
sc = json.load(open('scenes.json'))
def dur(f): return float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',f]))
LEAD, TAIL, FPS = 0.45, 0.75, 30
srt, t0, lst, jobs = [], 0.0, [], []
def ts(t): h=int(t//3600); m=int(t%3600//60); s=t%60; return f"{h:02}:{m:02}:{int(s):02},{int((s%1)*1000):03}"
for s in sc:
    a = f"audio/{s['id']}.mp3"; ad = dur(a); D = LEAD + ad + TAIL; N = int(D*FPS)
    pins = s.get('pins')
    if pins:
        fx = 524 + sum(p[0] for p in pins)/len(pins)/100*1340; fy = 121 + sum(p[1] for p in pins)/len(pins)/100*837
        fx = (fx + 1192)/2; fy = (fy + 540)/2   # meio-termo entre foco e centro da tela
    else: fx, fy = 960, 540
    zmax = 1.035 if pins else 1.02
    z = f"1+({zmax}-1)*on/{N}"
    vf = (f"scale=3840:2160:flags=lanczos,zoompan=z='{z}':x='({fx}*2)-(iw/zoom/2)*({fx}/960)':y='({fy}*2)-(ih/zoom/2)*({fy}/540)':d={N}:s=1920x1080:fps={FPS},"
          f"fade=t=in:st=0:d=0.35:color=0xF4F7FC,fade=t=out:st={D-0.35:.2f}:d=0.35:color=0xF4F7FC,format=yuv420p")
    out = f"clips/{s['id']}.mp4"
    jobs.append(['ffmpeg','-y','-v','error','-threads','2','-loop','1','-i',f"slides/{s['id']}.png",'-i',a,
        '-filter_complex',f"[0:v]{vf}[v];[1:a]adelay={int(LEAD*1000)}|{int(LEAD*1000)},apad,atrim=0:{D:.3f},aresample=48000[a]",
        '-map','[v]','-map','[a]','-t',f"{D:.3f}",'-c:v','libx264','-preset','medium','-crf','18','-r',str(FPS),'-c:a','aac','-b:a','160k','-ac','2',out])
    real = D
    # legendas: divide a fala em frases, tempo proporcional ao nº de caracteres
    parts = [p.strip() for p in re.split(r'(?<=[.!?:])\s+', s['say']) if p.strip()]
    tot = sum(len(p) for p in parts); cur = t0 + LEAD
    for p in parts:
        d = ad*len(p)/tot; srt.append((cur, cur+d, p)); cur += d
    t0 += real; lst.append(f"file '{out}'")
    print(s['id'], round(real,2))
from concurrent.futures import ThreadPoolExecutor
with ThreadPoolExecutor(6) as ex: list(ex.map(lambda j: subprocess.run(j, check=True), jobs))
open('list.txt','w').write('\n'.join(lst))
txt = s = ''
with open('Prisma-Video-Tutorial.srt','w') as f:
    for i,(a,b,p) in enumerate(srt,1):
        p = p.replace('I A', 'IA').replace('arroba p x ponto com ponto b r','@px.com.br').replace('Control K','Ctrl K').replace('Digite arroba','Digite @')
        f.write(f"{i}\n{ts(a)} --> {ts(b)}\n{p}\n\n")
subprocess.run(['ffmpeg','-y','-v','error','-f','concat','-safe','0','-i','list.txt','-i','Prisma-Video-Tutorial.srt','-map','0','-map','1','-c','copy','-c:s','mov_text','-metadata:s:s:0','language=por','-movflags','+faststart','Prisma-Video-Tutorial.mp4'], check=True)
print('total', dur('Prisma-Video-Tutorial.mp4'))
