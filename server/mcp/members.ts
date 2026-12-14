/**
 * Encontra membros do workspace pelo nome ou e-mail, para as tools do MCP
 * aceitarem pessoas como aparecem numa conversa ou ata ("Bia", "Ana Souza",
 * "ana@px.com.br") sem o modelo precisar conhecer ids internos. A busca é
 * sempre dentro do workspace real do recurso, nunca em outro.
 */

export type MemberMatch =
  | { status: 'ok'; userId: string; name: string }
  | { status: 'not_found' }
  | { status: 'ambiguous'; candidates: string[] };

interface MemberRow {
  userId: string;
  displayName: string;
  email: string;
}

export const normalizeName = (v: unknown) =>
  typeof v === 'string' ? v.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase() : '';

async function loadMembers(firestore: FirebaseFirestore.Firestore, workspaceId: string): Promise<MemberRow[]> {
  const snap = await firestore.collection('workspaceMembers').where('workspaceId', '==', workspaceId).get();
  return snap.docs
    .map((d) => d.data() || {})
    .filter((m) => typeof m.userId === 'string' && m.userId)
    .map((m) => ({ userId: m.userId, displayName: String(m.displayName ?? ''), email: String(m.email ?? '') }));
}

/**
 * Ordem de busca: e-mail ou nome completo exatos; depois o primeiro nome;
 * depois o nome contendo o texto (ex.: "Souza"). Para no primeiro critério
 * que encontrar alguém: uma pessoa = ok, mais de uma = ambíguo.
 */
function match(members: MemberRow[], raw: string): MemberMatch {
  const key = normalizeName(raw);
  if (!key) return { status: 'not_found' };
  const rules: ((m: MemberRow) => boolean)[] = [
    (m) => normalizeName(m.email) === key || normalizeName(m.displayName) === key,
    (m) => normalizeName(m.displayName).split(' ')[0] === key,
    (m) => key.length >= 3 && normalizeName(m.displayName).includes(key),
  ];
  for (const rule of rules) {
    const hits = members.filter(rule);
    if (hits.length === 1) return { status: 'ok', userId: hits[0].userId, name: hits[0].displayName || hits[0].email };
    if (hits.length > 1) return { status: 'ambiguous', candidates: hits.map((h) => h.displayName || h.email) };
  }
  return { status: 'not_found' };
}

export async function findMemberByName(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  name: string
): Promise<MemberMatch> {
  return match(await loadMembers(firestore, workspaceId), name);
}

/** Vários nomes de uma vez: ids encontrados e nomes não resolvidos (desconhecidos ou ambíguos). */
export async function findMembersByName(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  names: string[]
): Promise<{ ids: string[]; unresolved: string[] }> {
  const members = await loadMembers(firestore, workspaceId);
  const ids: string[] = [];
  const unresolved: string[] = [];
  for (const raw of names) {
    if (!normalizeName(raw)) continue;
    const m = match(members, raw);
    if (m.status === 'ok') ids.push(m.userId);
    else unresolved.push(raw);
  }
  return { ids: [...new Set(ids)], unresolved };
}

/** Mensagem para o modelo quando o responsável não pôde ser identificado. */
export function memberMatchError(name: string, m: Exclude<MemberMatch, { status: 'ok' }>): string {
  return m.status === 'ambiguous'
    ? `Há mais de uma pessoa que corresponde a "${name}": ${m.candidates.join(', ')}. Pergunte ao usuário qual delas e informe o nome completo.`
    : `Não encontrei "${name}" entre os membros do workspace. Confirme o nome com o usuário (nome completo ou e-mail).`;
}
