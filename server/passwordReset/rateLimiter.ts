/**
 * Limitador de taxa em memória (janela fixa por chave), usado pela rota de
 * redefinição de senha. Suficiente para a instância única do servidor; com
 * várias instâncias cada uma teria seus próprios contadores.
 */
export class FixedWindowRateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly maxKeys = 10_000
  ) {}

  /** Registra uma tentativa; false quando a chave já esgotou a janela atual. */
  consume(key: string): boolean {
    const now = this.now();
    if (this.hits.size >= this.maxKeys) this.prune(now);

    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      // Sob inundação de chaves distintas, recusa em vez de crescer sem limite.
      if (this.hits.size >= this.maxKeys) return false;
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (entry.count >= this.limit) return false;
    entry.count += 1;
    return true;
  }

  private prune(now: number) {
    for (const [key, entry] of this.hits) {
      if (entry.resetAt <= now) this.hits.delete(key);
    }
  }
}
