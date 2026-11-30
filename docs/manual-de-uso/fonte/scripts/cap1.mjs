import { launch, seedAs, sleep } from './lib.mjs';
const { browser, page } = await launch();
const shot = async (n, o={}) => { await sleep(500); await page.screenshot({ path: `shots/${n}.png`, ...o }); console.log('ok', n); };
const safe = async (n, fn) => { try { await fn(); } catch (e) { console.log('FAIL', n, e.message.split('\n')[0]); await page.keyboard.press('Escape').catch(()=>{}); } };

// Login
await seedAs(page, 'ana', { login: false });
await safe('01', async () => { await shot('01-login'); });
await safe('02', async () => { await page.getByText('Esqueceu a senha?').click(); await shot('02-esqueci-senha'); });

await seedAs(page, 'ana');
await safe('03', async () => { await shot('03-painel'); });
await safe('03b', async () => { await page.locator('main').evaluate(m => m.scrollTo(0, 99999)).catch(()=>{}); await page.mouse.wheel(0, 3000); await shot('03b-painel-baixo'); await page.mouse.wheel(0, -5000); });
await safe('04', async () => { await page.locator('aside button', { hasText: 'Geral' }).first().click(); await shot('04-troca-workspace'); });
await safe('05', async () => { await page.getByText('+ Criar Workspace').click(); await shot('05-criar-workspace'); await page.keyboard.press('Escape'); });
await safe('06', async () => { await page.locator('aside').getByText('Caixa de Entrada').click(); await shot('06-caixa-entrada'); });
await safe('07', async () => { await page.getByLabel('Notificações').click(); await shot('07-sino-notificacoes'); await page.getByLabel('Notificações').click(); });
await safe('08', async () => { await page.locator('aside').getByText('Todos os Projetos').click(); await shot('08-projetos'); });
await safe('09', async () => { await page.getByText('Ver Arquivados').click(); await shot('09-projetos-arquivados'); await page.getByText('Ver Projetos Ativos').click(); });
await safe('10', async () => { await page.locator('main').getByRole('button', { name: 'Novo Projeto' }).click(); await shot('10-novo-projeto'); await page.keyboard.press('Escape'); });
await safe('11', async () => { await page.locator('aside').getByText('Marketing').click(); await shot('11-projeto-kanban'); });
await safe('12', async () => { await page.getByTitle('Opções do status').nth(3).click(); await shot('12-menu-coluna'); await page.keyboard.press('Escape'); await page.mouse.click(5,5); });
await safe('13', async () => { await page.locator('main').getByRole('button', { name: 'Lista' }).click(); await shot('13-projeto-lista'); });
await safe('14', async () => { await page.locator('main').getByRole('button', { name: /Filtros/ }).click(); await shot('14-lista-filtros'); });
await safe('15', async () => { await page.locator('main').getByRole('button', { name: 'Calendário' }).click(); await shot('15-projeto-calendario'); });
await safe('16', async () => { await page.getByRole('button', { name: /Resumo Prisma IA/ }).click(); await sleep(2500); await shot('16-resumo-ia'); await page.keyboard.press('Escape'); });
await browser.close();
