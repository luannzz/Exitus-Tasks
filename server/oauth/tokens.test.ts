/**
 * Testes unitários de server/oauth/tokens.ts (Etapa 3).
 * `bun test server/oauth/tokens.test.ts`
 */
import { describe, test, expect, beforeAll } from 'bun:test';

beforeAll(() => {
  process.env.MCP_OAUTH_JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
  process.env.MCP_ISSUER_URL = 'https://mcp.test.local';
});

import jwt from 'jsonwebtoken';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  generateOpaqueToken,
  hashOpaqueToken,
  signAccessTokenJwt,
  verifyAccessTokenJwt,
} from './tokens';

describe('generateOpaqueToken / hashOpaqueToken', () => {
  test('gera tokens opacos aleatórios e únicos', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
  });

  test('hashOpaqueToken é determinístico e não reversível/trivial', () => {
    const token = generateOpaqueToken();
    const hash1 = hashOpaqueToken(token);
    const hash2 = hashOpaqueToken(token);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(token);
    expect(hash1).toHaveLength(64); // sha256 hex
  });
});

describe('signAccessTokenJwt / verifyAccessTokenJwt', () => {
  test('assina e verifica um access token válido, com firebaseUid como sub', () => {
    const { token, expiresAt } = signAccessTokenJwt({
      sub: 'firebase-uid-123',
      clientId: 'client-abc',
      scope: 'mcp:tools',
    });

    expect(typeof token).toBe('string');
    expect(expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));

    const claims = verifyAccessTokenJwt(token);
    expect(claims.sub).toBe('firebase-uid-123');
    expect(claims.client_id).toBe('client-abc');
    expect(claims.scope).toBe('mcp:tools');
    expect(claims.iss).toBe('https://mcp.test.local');
    expect(claims.aud).toBe('https://mcp.test.local');
    expect(typeof claims.jti).toBe('string');
  });

  test('expires_in do access token corresponde a ACCESS_TOKEN_TTL_SECONDS (curta duração)', () => {
    const before = Math.floor(Date.now() / 1000);
    const { expiresAt } = signAccessTokenJwt({ sub: 'uid', clientId: 'c', scope: '' });
    expect(expiresAt - before).toBeLessThanOrEqual(ACCESS_TOKEN_TTL_SECONDS);
    expect(expiresAt - before).toBeGreaterThan(ACCESS_TOKEN_TTL_SECONDS - 5);
    expect(ACCESS_TOKEN_TTL_SECONDS).toBeLessThanOrEqual(60 * 60); // no máximo 1h
  });

  test('rejeita access token expirado', () => {
    const secret = process.env.MCP_OAUTH_JWT_SECRET!;
    const issuer = process.env.MCP_ISSUER_URL!;
    const expiredToken = jwt.sign({ scope: 'x', client_id: 'c' }, secret, {
      algorithm: 'HS256',
      issuer,
      audience: issuer,
      subject: 'uid',
      jwtid: 'jti-expired',
      expiresIn: -10, // já expirado
    });

    expect(() => verifyAccessTokenJwt(expiredToken)).toThrow(/inválido ou expirado/);
  });

  test('rejeita access token assinado com segredo errado', () => {
    const issuer = process.env.MCP_ISSUER_URL!;
    const forged = jwt.sign({ scope: 'x', client_id: 'c' }, 'wrong-secret', {
      algorithm: 'HS256',
      issuer,
      audience: issuer,
      subject: 'uid',
      jwtid: 'jti-forged',
      expiresIn: 3600,
    });

    expect(() => verifyAccessTokenJwt(forged)).toThrow();
  });

  test('rejeita access token com issuer diferente de MCP_ISSUER_URL', () => {
    const secret = process.env.MCP_OAUTH_JWT_SECRET!;
    const wrongIssuerToken = jwt.sign({ scope: 'x', client_id: 'c' }, secret, {
      algorithm: 'HS256',
      issuer: 'https://attacker.example.com',
      audience: 'https://attacker.example.com',
      subject: 'uid',
      jwtid: 'jti-wrong-iss',
      expiresIn: 3600,
    });

    expect(() => verifyAccessTokenJwt(wrongIssuerToken)).toThrow();
  });

  test('rejeita token malformado', () => {
    expect(() => verifyAccessTokenJwt('isto-nao-e-um-jwt')).toThrow();
  });

  test('rejeita token assinado com algoritmo diferente de HS256 (none)', () => {
    const issuer = process.env.MCP_ISSUER_URL!;
    const noneAlgToken = jwt.sign({ scope: 'x', client_id: 'c', sub: 'uid' }, '', {
      algorithm: 'none',
      issuer,
      audience: issuer,
      expiresIn: 3600,
    });

    expect(() => verifyAccessTokenJwt(noneAlgToken)).toThrow();
  });

  test('não expõe o segredo nem o token bruto na mensagem de erro', () => {
    const secret = process.env.MCP_OAUTH_JWT_SECRET!;
    try {
      verifyAccessTokenJwt('token.invalido.aqui');
      throw new Error('deveria ter lançado');
    } catch (err: any) {
      expect(String(err.message)).not.toContain(secret);
      expect(String(err.message)).not.toContain('token.invalido.aqui');
    }
  });
});
