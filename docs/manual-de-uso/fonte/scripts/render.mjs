import { chromium } from 'playwright';
import fs from 'fs';
const S = process.env.S; const sc = JSON.parse(fs.readFileSync(`${S}/video/scenes.json`));
const only = process.argv[2];
const css = `
*{box-sizing:border-box;margin:0}
body{width:1920px;height:1080px;overflow:hidden;font-family:Outfit,sans-serif;background:#F4F7FC;color:#0F172A;position:relative}
.bgshape{position:absolute;border-radius:28%;background:#E9EFFD}
.left{position:absolute;left:72px;top:0;bottom:0;width:430px;display:flex;flex-direction:column;justify-content:center}
.brand{position:absolute;left:72px;top:56px;display:flex;align-items:center;gap:14px;font-weight:800;letter-spacing:.14em;font-size:22px;color:#162C75}
.brand i{width:40px;height:40px;border-radius:30%;background:#3B6AE0;color:#fff;display:grid;place-items:center;font-style:normal;font-size:18px}
.kicker{font-size:20px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#3B6AE0;margin-bottom:18px}
h1{font-size:60px;line-height:1.05;letter-spacing:-.02em;font-weight:800;color:#162C75}
.cap{margin-top:28px;font-size:26px;line-height:1.4;color:#475569}
.num{position:absolute;left:72px;bottom:56px;font-size:18px;color:#94A3B8;font-weight:600}
.shot{position:absolute;right:56px;top:50%;transform:translateY(-50%);width:1340px;height:837.5px;border-radius:22px;overflow:hidden;box-shadow:0 30px 80px rgba(22,44,117,.22),0 0 0 1px rgba(22,44,117,.08)}
.shot img{width:100%;height:100%;display:block}
.ov{position:absolute;right:56px;top:50%;transform:translateY(-50%);width:1340px;height:837.5px;pointer-events:none}
.arr{position:absolute;width:44px;height:26px;margin:-13px 0 0 -44px;filter:drop-shadow(0 2px 3px rgba(15,23,42,.35))}
.arr.up{transform-origin:44px 13px;transform:rotate(-90deg)}.arr.up b{transform:rotate(90deg);right:12px;top:-24px}
.arr b{position:absolute;right:40px;top:1px;width:24px;height:24px;border-radius:50%;background:#E11D48;color:#fff;font-size:14px;font-weight:700;display:grid;place-items:center;border:2px solid #fff}
.center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.dark{background:#162C75;color:#fff}.dark h1{color:#fff;font-size:96px}.dark .cap{color:#C7D4F7;font-size:32px}.dark .kicker{color:#8FA9EC}.dark .bgshape{background:#2C4FB8;opacity:.5}
.tree{display:flex;flex-direction:column;gap:22px;margin-top:50px;width:1100px;text-align:left}
.lv{border-radius:22px;padding:26px 34px;border:3px solid;background:#fff}
.lv b{font-size:34px;color:#162C75}.lv span{display:block;font-size:24px;color:#475569;margin-top:4px}
.mail{width:900px;margin-top:40px;background:#fff;border-radius:22px;box-shadow:0 30px 80px rgba(22,44,117,.18);text-align:left;overflow:hidden}
.mail .hd{background:#162C75;color:#fff;padding:26px 36px;font-size:26px;font-weight:700}
.mail .row{display:flex;justify-content:space-between;padding:22px 36px;border-bottom:1px solid #E2E8F0;font-size:26px}
.mail .row span:last-child{font-weight:700}
`;
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
for (const [i, s] of sc.entries()) {
  if (only && s.id !== only) continue;
  let body;
  const num = `<div class="num">${String(i).padStart(2,'0')} / ${String(sc.length-1).padStart(2,'0')}</div>`;
  if (s.type === 'title') {
    body = `<body class="dark"><div class="bgshape" style="width:700px;height:700px;right:-200px;top:-220px"></div><div class="bgshape" style="width:380px;height:380px;left:-120px;bottom:-140px"></div>
      <div class="center"><div class="brand" style="position:static;color:#fff;margin-bottom:60px;font-size:30px"><i style="width:56px;height:56px;font-size:26px">◆</i>PRISMA</div>
      <div class="kicker">${s.kicker}</div><h1>${s.title}</h1><div class="cap">${s.caption}</div></div></body>`;
  } else if (s.type === 'concepts') {
    const L = [['Workspace','O espaço geral, com todos os setores da empresa','#162C75',0],['Projeto = Setor','Ex.: Comercial, Marketing, Tráfego Pago','#3B6AE0',70],['Tarefa','Uma entrega do setor: responsável, prioridade e prazo','#8FA9EC',140],['Subtarefa','Um passo da tarefa — calcula o progresso','#C7D4F7',210]];
    body = `<body><div class="bgshape" style="width:600px;height:600px;right:-180px;top:-200px"></div><div class="center"><div class="kicker">${s.kicker}</div><h1>${s.title}</h1>
      <div class="tree">${L.map(([t,d,c,m])=>`<div class="lv" style="border-color:${c};margin-left:${m}px"><b>${t}</b><span>${d}</span></div>`).join('')}</div></div></body>`;
  } else if (s.type === 'email') {
    body = `<body><div class="bgshape" style="width:600px;height:600px;right:-180px;top:-200px"></div><div class="center"><div class="kicker">${s.kicker}</div><h1>${s.title}</h1>
      <div class="mail"><div class="hd">Seu Resumo de Tarefas | Prisma</div>
      <div class="row"><span>🔴 Atrasados</span><span>2</span></div><div class="row"><span>🟠 Vencem hoje</span><span>1</span></div>
      <div class="row"><span>🔵 Próximos itens (7 dias)</span><span>4</span></div><div class="row" style="border:0"><span>⚪ Em andamento</span><span>3</span></div></div>
      <div class="cap">Segunda a sexta, a partir das 8h · só o que está atribuído a você</div></div></body>`;
  } else {
    const img = 'data:image/png;base64,' + fs.readFileSync(`${S}/tools/shots/${s.img}.png`).toString('base64');
    body = `<body><div class="bgshape" style="width:520px;height:520px;left:-200px;bottom:-200px"></div>
      <div class="brand"><i>◆</i>PRISMA</div>
      <div class="left"><div class="kicker">${s.kicker}</div><h1>${s.title}</h1><div class="cap">${s.caption}</div></div>${num}
      <div class="shot"><img src="${img}"></div><div class="ov">${(s.pins||[]).map(([x,y,dir],k)=>`<div class="arr ${dir||''}" style="left:${x}%;top:${y}%"><svg width="44" height="26" viewBox="0 0 44 26"><path d="M4 9.5h22V3l16 10-16 10v-6.5H4z" fill="#E11D48" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke"/></svg><b>${k+1}</b></div>`).join('')}</div></body>`;
  }
  await p.setContent(`<html><head><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300..800&display=swap" rel="stylesheet"><style>${css}</style></head>${body}</html>`, { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${S}/video/slides/${s.id}.png` });
  console.log('slide', s.id);
}
await b.close();
