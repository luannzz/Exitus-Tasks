import crypto from 'crypto';
import { getAuth } from 'firebase-admin/auth';
import type { EmailProvider } from '../emailProvider';
import { generateDailyDigestForUser, getHourInTimeZone, hasPendingWork, isBusinessDay, toCalendarDateKey } from './generator';
import { renderDailyDigestEmail } from './template';

/**
 * Disparo do resumo diário. Um único ponto de entrada (runDailyDigests) é
 * usado tanto pelo agendador em processo (startDailyDigestScheduler) quanto
 * pelo endpoint POST /api/daily-digest/run (server.ts), que pode ser chamado
 * por um cron externo para "acordar" a instância free do Render.
 *
 * Idempotência: antes de enviar, cria o documento
 * dailyDigestDeliveries/{uid}_{YYYY-MM-DD} com create() — que falha se já
 * existir —, então cada usuário recebe no máximo um resumo por dia mesmo com
 * vários disparos simultâneos. A coleção é só do servidor (sem regra no
 * firestore.rules => negada ao client SDK).
 *
 * Dias úteis: o resumo só é enviado de segunda a sexta (no DIGEST_TIMEZONE).
 * Sábado e domingo resultam em 'weekend' sem registrar entrega; só `force`
 * (envio manual para um uid) ignora a regra.
 */

export const DELIVERIES_COLLECTION = 'dailyDigestDeliveries';

// Configuração por usuário, em users/{uid}.dailyDigest — estrutura preparada
// para uma futura tela de preferências; hoje ausente = valores padrão.
export interface DailyDigestSettings {
  enabled: boolean;
  hour: number; // 0-23, no fuso DIGEST_TIMEZONE
}

export const DEFAULT_DIGEST_SETTINGS: DailyDigestSettings = { enabled: true, hour: 8 };

export function resolveDigestSettings(raw: unknown): DailyDigestSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof DailyDigestSettings, unknown>>;
  const hour = typeof value.hour === 'number' && Number.isInteger(value.hour) && value.hour >= 0 && value.hour <= 23
    ? value.hour
    : DEFAULT_DIGEST_SETTINGS.hour;
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_DIGEST_SETTINGS.enabled,
    hour,
  };
}

export function isDailyDigestEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.DAILY_DIGEST_ENABLED?.trim().toLowerCase() === 'true';
}

export type DigestOutcome =
  | 'sent'
  | 'dry_run'
  | 'disabled'
  | 'weekend'
  | 'not_yet'
  | 'already_sent'
  | 'empty'
  | 'no_email'
  | 'failed';

export interface DigestRunResult {
  userId: string;
  outcome: DigestOutcome;
  counts?: { overdue: number; dueToday: number; upcoming: number };
  error?: string;
}

export interface RunDailyDigestsOptions {
  firestore: FirebaseFirestore.Firestore;
  provider: EmailProvider | null;
  now?: Date;
  // Restringe a execução a um usuário (teste manual).
  onlyUserId?: string;
  // Ignora dia útil, horário, preferência e o controle "já enviado hoje" (teste manual).
  force?: boolean;
  // Gera o resumo mas não envia nem registra entrega.
  dryRun?: boolean;
  appUrl?: string;
  // Injetável para testes; padrão: e-mail da conta no Firebase Auth.
  resolveUserEmail?: (userId: string, userDoc: Record<string, any>) => Promise<string | undefined>;
}

async function defaultResolveUserEmail(userId: string, userDoc: Record<string, any>): Promise<string | undefined> {
  // Fonte de verdade: o e-mail da conta no Firebase Auth. O users/{uid}.email
  // (sincronizado no login) é só um fallback para quando o Auth não responde.
  try {
    const record = await getAuth().getUser(userId);
    if (record.email) return record.email;
  } catch (err: any) {
    console.warn('[DailyDigest] Falha ao ler e-mail no Firebase Auth:', { userId, code: err?.code });
  }
  return typeof userDoc.email === 'string' && userDoc.email.includes('@') ? userDoc.email : undefined;
}

async function claimDelivery(ref: FirebaseFirestore.DocumentReference, userId: string, date: string): Promise<boolean> {
  try {
    await ref.create({ userId, date, status: 'sending', createdAt: new Date().toISOString() });
    return true;
  } catch (err: any) {
    // 6 = ALREADY_EXISTS (gRPC)
    if (err?.code === 6 || err?.code === 'already-exists' || /already exists/i.test(err?.message ?? '')) return false;
    throw err;
  }
}

export async function runDailyDigests(options: RunDailyDigestsOptions): Promise<DigestRunResult[]> {
  const { firestore, provider, force = false, dryRun = false } = options;
  const now = options.now ?? new Date();
  const today = toCalendarDateKey(now);
  const currentHour = getHourInTimeZone(now);
  const businessDay = isBusinessDay(now);
  const resolveEmail = options.resolveUserEmail ?? defaultResolveUserEmail;

  const userDocs: Array<{ id: string; data: Record<string, any> }> = [];
  if (options.onlyUserId) {
    const snap = await firestore.collection('users').doc(options.onlyUserId).get();
    if (snap.exists) userDocs.push({ id: snap.id, data: snap.data() ?? {} });
  } else {
    const snap = await firestore.collection('users').get();
    snap.docs.forEach((d) => userDocs.push({ id: d.id, data: d.data() ?? {} }));
  }

  const results: DigestRunResult[] = [];
  // Sequencial de propósito: volume mínimo (poucos usuários) e respeita limites de taxa do provedor.
  for (const { id: userId, data: userDoc } of userDocs) {
    const settings = resolveDigestSettings(userDoc.dailyDigest);
    if (!force && !settings.enabled) {
      results.push({ userId, outcome: 'disabled' });
      continue;
    }
    if (!force && !businessDay) {
      results.push({ userId, outcome: 'weekend' });
      continue;
    }
    if (!force && currentHour < settings.hour) {
      results.push({ userId, outcome: 'not_yet' });
      continue;
    }

    const deliveryRef = firestore.collection(DELIVERIES_COLLECTION).doc(`${userId}_${today}`);
    const usesClaim = !force && !dryRun;
    try {
      if (usesClaim && !(await claimDelivery(deliveryRef, userId, today))) {
        results.push({ userId, outcome: 'already_sent' });
        continue;
      }

      const digest = await generateDailyDigestForUser(firestore, userId, now);
      const counts = { overdue: digest.overdue.length, dueToday: digest.dueToday.length, upcoming: digest.upcoming.length };

      if (!hasPendingWork(digest)) {
        if (usesClaim) await deliveryRef.update({ status: 'skipped_empty', updatedAt: new Date().toISOString() });
        results.push({ userId, outcome: 'empty', counts });
        continue;
      }
      if (dryRun) {
        results.push({ userId, outcome: 'dry_run', counts });
        continue;
      }

      const email = await resolveEmail(userId, userDoc);
      if (!email) {
        if (usesClaim) await deliveryRef.delete();
        results.push({ userId, outcome: 'no_email', counts });
        continue;
      }
      if (!provider) throw new Error('Provedor de e-mail não configurado.');

      const rendered = renderDailyDigestEmail(digest, {
        userName: typeof userDoc.displayName === 'string' ? userDoc.displayName : undefined,
        appUrl: options.appUrl,
      });
      const sent = await provider.send({ to: email, toName: userDoc.displayName, ...rendered });
      if (!sent.success) throw new Error(sent.error || 'Falha no envio.');

      if (usesClaim) {
        await deliveryRef.update({ status: 'sent', provider: provider.name, messageId: sent.messageId ?? null, sentAt: new Date().toISOString() });
      }
      console.log('[DailyDigest] Enviado', { userId, provider: provider.name, messageId: sent.messageId, ...counts });
      results.push({ userId, outcome: 'sent', counts });
    } catch (err: any) {
      // Libera o dia para uma nova tentativa no próximo disparo.
      if (usesClaim) await deliveryRef.delete().catch(() => {});
      console.error('[DailyDigest] Falha', { userId, message: err?.message });
      results.push({ userId, outcome: 'failed', error: err?.message || 'Erro inesperado.' });
    }
  }
  return results;
}

/** Comparação em tempo constante do segredo do endpoint de disparo. */
export function isValidCronSecret(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const SCHEDULER_INTERVAL_MS = 15 * 60 * 1000;
const SCHEDULER_STARTUP_DELAY_MS = 60 * 1000;

/**
 * Agendador em processo: verifica a cada 15 min (e ~1 min após o boot) quem já
 * passou do horário preferido e ainda não recebeu o resumo do dia. Funciona
 * sozinho em instâncias sempre ligadas; no plano free do Render (que hiberna
 * sem tráfego), um cron externo chamando POST /api/daily-digest/run garante o
 * disparo — os dois caminhos são idempotentes entre si.
 */
export function startDailyDigestScheduler(getOptions: () => RunDailyDigestsOptions | null): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    const options = getOptions();
    if (!options) return;
    running = true;
    try {
      const results = await runDailyDigests(options);
      const sent = results.filter((r) => r.outcome === 'sent').length;
      const failed = results.filter((r) => r.outcome === 'failed').length;
      if (sent || failed) console.log('[DailyDigest] Ciclo concluído', { sent, failed });
    } catch (err: any) {
      console.error('[DailyDigest] Erro no ciclo do agendador:', err?.message || err);
    } finally {
      running = false;
    }
  };
  const startup = setTimeout(tick, SCHEDULER_STARTUP_DELAY_MS);
  const interval = setInterval(tick, SCHEDULER_INTERVAL_MS);
  startup.unref?.();
  interval.unref?.();
  return () => {
    clearTimeout(startup);
    clearInterval(interval);
  };
}
