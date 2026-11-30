import { launch, seedAs, sleep } from './lib.mjs';
const { browser, page } = await launch();
const shot = async (n, o={}) => { await sleep(600); await page.screenshot({ path: `shots/${n}.png`, ...o }); console.log('ok', n); };
const safe = async (n, fn) => { try { await fn(); } catch (e) { console.log('FAIL', n, e.message.split('\n')[0]); await page.keyboard.press('Escape').catch(()=>{}); } };
const nav = (t) => page.locator('aside').getByText(t, { exact: true }).click();
await seedAs(page, 'ana');

await safe('17', async () => {
  await page.locator('header').getByRole('button', { name: 'Nova Tarefa' }).click(); await sleep(400);
  await page.getByPlaceholder('Ex: Desenvolver fluxo de checkout').fill('Post de lançamento no LinkedIn');
  await page.getByPlaceholder('Detalhes adicionais, critérios de aceitação...').fill('Publicar o anúncio oficial da campanha de verão com o key visual aprovado.');
  await shot('17-nova-tarefa');
  await page.getByRole('button', { name: /IA Sugerir/ }).click(); await sleep(1500); await shot('17b-nova-tarefa-ia');
  await page.keyboard.press('Escape');
});
await safe('18', async () => {
  await nav('Marketing'); await sleep(500);
  await page.locator('main').getByText('Criar key visual da campanha').first().click(); await sleep(800);
  await shot('18-tarefa-detalhe');
});
await safe('19', async () => { await page.getByRole('button', { name: /Sugerir Subtarefas/ }).click(); await sleep(1500); await shot('19-tarefa-ia-subtarefas'); });
await safe('19b', async () => { await page.getByRole('button', { name: /Descartar/ }).first().click(); });
await safe('20', async () => { await page.getByRole('button', { name: /Comentários/ }).click(); await sleep(400); await shot('20-tarefa-comentarios');
  const box = page.getByPlaceholder('Escreva um comentário ou atualização...'); await box.click(); await box.type('Ótimo trabalho! @Car', { delay: 30 }); await sleep(500); await shot('20b-mencao'); await box.fill(''); });
await safe('21', async () => { await page.getByRole('button', { name: /Anexos/ }).click(); await shot('21-tarefa-anexos'); });
await safe('22', async () => { await page.getByRole('button', { name: /Histórico/ }).click(); await shot('22-tarefa-historico'); });
await safe('22b', async () => { await page.getByRole('button', { name: /Subtarefas/ }).first().click(); await page.getByRole('button', { name: /Gerenciar/ }).first().click().catch(()=>{}); await shot('23-tags'); await page.getByRole('button', { name: /Concluir/ }).first().click().catch(()=>{}); });
await safe('22c', async () => { await page.getByRole('button', { name: /Estruturar com IA/ }).scrollIntoViewIfNeeded(); await shot('24-tarefa-topo'); });
await safe('close', async () => { await page.getByLabel('Fechar').first().click(); await sleep(400); });
await safe('25', async () => { await page.getByTitle('Opções do status').nth(0).click(); await page.getByRole('menuitem', { name: /Excluir status/ }).click(); await sleep(400); await shot('25-excluir-status'); await page.getByRole('button', { name: 'Cancelar' }).click(); });
await safe('26', async () => { await nav('Minhas Tarefas'); await shot('26-minhas-tarefas'); });
await safe('27', async () => { await nav('Calendário'); await shot('27-calendario'); });
await safe('28', async () => { await nav('Equipe e Membros'); await shot('28-equipe'); await page.mouse.wheel(0, 2000); await page.locator('main').evaluate(m=>m.scrollTo(0,99999)).catch(()=>{}); await shot('28b-equipe-convites'); });
await safe('29', async () => { await page.getByRole('button', { name: /Convidar Membro/ }).first().click(); await page.getByPlaceholder('colaborador@empresa.com').fill('fernanda.lima@px.com.br'); await shot('29-convidar'); await page.keyboard.press('Escape'); });
await safe('30', async () => { await page.keyboard.press('Control+k'); await page.keyboard.type('campanha', { delay: 40 }); await shot('30-busca'); await page.keyboard.press('Escape'); });
await safe('31', async () => { await page.locator('header').getByText('Ana Ribeiro').click(); await shot('31-menu-usuario'); await page.mouse.click(700, 500); });

for (const [k, n] of [['bruno','32-visao-admin'],['carla','33-visao-membro'],['elisa','34-visao-visualizador']]) {
  await safe(n, async () => { await seedAs(page, k); await nav('Equipe e Membros'); await shot(n + '-equipe'); await nav('Marketing'); await shot(n + '-kanban'); });
}
await browser.close();
