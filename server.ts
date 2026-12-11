import express from 'express';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { initializeApp, applicationDefault, cert, getApps } from 'firebase-admin/app';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { tokenHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/token.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import {
  createOAuthMetadata,
  mcpAuthMetadataRouter,
  getOAuthProtectedResourceMetadataUrl,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { sendInvitationEmail } from './server/emailService';
import { verifyAuthToken, getFirestoreAdmin, isUidFromAllowedDomain } from './server/authContext';
import { resolveFirebaseTarget, type FirebaseTarget } from './server/appEnv';
import { createMcpServer } from './server/mcp/server';
import { registerWorkflowRoutes } from './server/workflow/routes';
import { registerSprintRoutes } from './server/sprints/routes';
import { FirestoreOAuthClientsStore } from './server/oauth/clientsStore';
import { FirestoreOAuthProvider } from './server/oauth/provider';
import { getOAuthIssuerUrl } from './server/oauth/config';
import { createOAuthAuthorizeDetailsHandler, createOAuthAuthorizeDecisionHandler } from './server/oauth/authorizeRoutes';
import { getConfiguredEmailProvider } from './server/emailProvider';
import { getAuth } from 'firebase-admin/auth';
import { createPasswordResetRequestHandler } from './server/passwordReset/passwordReset';
import {
  isDailyDigestEnabled,
  isValidCronSecret,
  runDailyDigests,
  startDailyDigestScheduler,
} from './server/dailyDigest/scheduler';

dotenv.config();

const app = express();
// PRISMA_PORT permite rodar outra instância lado a lado (ex.: dev:emulator na 3001).
const PORT = Number(process.env.PRISMA_PORT) || 3000;

app.use(express.json());

// Ambiente (APP_ENV) e projeto Firebase do servidor. Homologação e emulador
// nunca podem apontar para o Firebase de produção (ver server/appEnv.ts).
let firebaseTarget: FirebaseTarget;
try {
  firebaseTarget = resolveFirebaseTarget();
} catch (envErr: any) {
  console.error(`[Ambiente] Configuração recusada: ${envErr?.message || envErr}`);
  process.exit(1);
}
const firebaseProjectId = firebaseTarget.projectId;
console.log(
  `[Ambiente] APP_ENV=${firebaseTarget.appEnv} · projeto Firebase: ${firebaseProjectId}` +
    (firebaseTarget.usesEmulators ? ' (EMULADORES locais)' : '')
);

// Initialize Firebase Admin SDK safely using Application Default Credentials
// or optional FIREBASE_SERVICE_ACCOUNT_KEY environment secret
if (!getApps().length) {
  try {
    let credential = firebaseTarget.usesEmulators ? undefined : applicationDefault();

    // Com os emuladores (FIRESTORE_EMULATOR_HOST/FIREBASE_AUTH_EMULATOR_HOST) o
    // Admin SDK não usa credenciais: nenhuma chave de serviço é carregada.
    // If an administrative service account key is explicitly provided via environment secret
    if (!firebaseTarget.usesEmulators && process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim()) {
      try {
        const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY.trim();
        const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
        const saConfig = JSON.parse(jsonStr);
        // A chave precisa ser do mesmo projeto Firebase do ambiente. Fora de
        // produção, uma chave de outro projeto (ex.: a de produção colada na
        // homologação) impede a inicialização.
        if (saConfig.project_id && saConfig.project_id !== firebaseProjectId) {
          const msg = `FIREBASE_SERVICE_ACCOUNT_KEY é do projeto "${saConfig.project_id}", mas o ambiente usa "${firebaseProjectId}".`;
          if (firebaseTarget.appEnv !== 'production') {
            console.error(`[Ambiente] Configuração recusada: ${msg}`);
            process.exit(1);
          }
          console.warn(`[Firebase Admin] Aviso: ${msg}`);
        }
        credential = cert(saConfig);
        console.log('[Firebase Admin] Initialized with FIREBASE_SERVICE_ACCOUNT_KEY certificate.');
      } catch (saErr) {
        console.warn('[Firebase Admin] Warning parsing FIREBASE_SERVICE_ACCOUNT_KEY, falling back to applicationDefault:', saErr);
      }
    }

    initializeApp(
      firebaseTarget.usesEmulators
        ? { projectId: firebaseProjectId } // emuladores: sem credenciais (nem busca de ADC)
        : { credential, projectId: firebaseProjectId }
    );
    console.log(`[Firebase Admin] Initialized for project ID: ${firebaseProjectId}`);
  } catch (err) {
    console.warn('[Firebase Admin] Init warning:', err);
  }
}

// ==========================================
// OAuth Provider do MCP (Etapas 2-5)
// ==========================================
// Instância única do provider OAuth 2.1 usada por todos os endpoints OAuth
// deste servidor: DCR (/register, Etapa 2), emissão de tokens (Etapa 3),
// fluxo de login/consentimento (/api/oauth/authorize/*, Etapa 4) e agora
// também a autenticação do próprio /mcp (Etapa 5). Requer Firestore Admin;
// se indisponível, esses endpoints respondem 503 em vez de caírem no
// fallback da SPA.
const oauthFirestore = getFirestoreAdmin();
const oauthClientsStore = oauthFirestore ? new FirestoreOAuthClientsStore(oauthFirestore) : null;
const oauthProvider =
  oauthFirestore && oauthClientsStore ? new FirestoreOAuthProvider(oauthFirestore, oauthClientsStore) : null;
if (!oauthProvider) {
  console.warn(
    '[OAuth] Firestore Admin indisponível — /register, /token, /authorize e /mcp (OAuth) não foram habilitados.'
  );
}

// Identificador do recurso protegido (RFC 8707/9728): o próprio endpoint /mcp.
const oauthResourceServerUrl = new URL('/mcp', getOAuthIssuerUrl());
const oauthProtectedResourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(oauthResourceServerUrl);

/**
 * Robust resolution of the public-facing URL for invitations and links.
 * Avoids internal, private AI Studio 'ais-dev-' URLs which trigger 403 / auth bridge redirects.
 */
function getPublicAppUrl(req: express.Request): string {
  // 1. Explicitly configured public URL (custom domain or public deploy)
  const envPublic = process.env.PUBLIC_APP_URL?.trim();
  if (envPublic) {
    return envPublic.replace(/\/+$/, '');
  }

  // 2. Shared App URL provided by environment or hosting platform
  const envShared = process.env.SHARED_APP_URL?.trim();
  if (envShared) {
    return envShared.replace(/\/+$/, '');
  }

  // 3. Request host from headers, as long as it is NOT an internal ais-dev- container URL
  const protocol = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || '';
  if (host && !host.includes('ais-dev-')) {
    return `${protocol}://${host}`.replace(/\/+$/, '');
  }

  // 4. APP_URL from environment only if it is NOT private ais-dev-
  const envApp = process.env.APP_URL?.trim();
  if (envApp && !envApp.includes('ais-dev-')) {
    return envApp.replace(/\/+$/, '');
  }

  // 5. Fallback: if only ais-dev- is available and no public URL was configured,
  // return request host but invitation receivers will need PUBLIC_APP_URL configured
  return `${protocol}://${host}`.replace(/\/+$/, '');
}

// Redefinição de senha: o backend gera o link (Admin SDK) apontando para a
// página /redefinir-senha e envia pelo provedor de e-mail configurado. Ver
// server/passwordReset/passwordReset.ts.
app.post('/api/auth/password-reset', createPasswordResetRequestHandler({ getAuth: () => getAuth() }));

// Canonical Default Workspace & Owner Configuration
const DEFAULT_WORKSPACE_ID = 'ws_default_1';
const DEFAULT_OWNER_UID = 'ThtDGUr3ovXgive7aeY3LeGafYJ2';
const DEFAULT_OWNER_EMAIL = 'luangaspar2016@gmail.com';
const DEFAULT_OWNER_NAME = 'Luan Gaspar';

// In-memory fallback stores for high resilience
const inMemoryInvitations = new Map<string, any>();

// Cryptographic token helpers
function generateInvitationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Reliable backend operation to ensure the default workspace and Owner document in Firestore
async function ensureDefaultWorkspaceAndOwner(firestore: FirebaseFirestore.Firestore | null): Promise<void> {
  if (!firestore) return;
  try {
    const wsRef = firestore.collection('workspaces').doc(DEFAULT_WORKSPACE_ID);
    const wsDoc = await wsRef.get();
    if (!wsDoc.exists) {
      await wsRef.set({
        id: DEFAULT_WORKSPACE_ID,
        name: 'TaskFlow HQ',
        description: 'Workspace principal para operações, produto e engenharia',
        ownerId: DEFAULT_OWNER_UID,
        createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
        updatedAt: new Date().toISOString(),
      });
      console.log(`[Backend Sync] Created default workspace ${DEFAULT_WORKSPACE_ID} with owner ${DEFAULT_OWNER_UID}`);
    } else {
      const data = wsDoc.data() || {};
      if (data.ownerId !== DEFAULT_OWNER_UID) {
        await wsRef.update({
          ownerId: DEFAULT_OWNER_UID,
          updatedAt: new Date().toISOString(),
        });
        console.log(`[Backend Sync] Updated workspace ${DEFAULT_WORKSPACE_ID} owner to ${DEFAULT_OWNER_UID}`);
      }
    }

    const memberDocId = `${DEFAULT_WORKSPACE_ID}_${DEFAULT_OWNER_UID}`;
    const memberRef = firestore.collection('workspaceMembers').doc(memberDocId);
    const memberDoc = await memberRef.get();
    if (!memberDoc.exists) {
      await memberRef.set({
        id: memberDocId,
        workspaceId: DEFAULT_WORKSPACE_ID,
        userId: DEFAULT_OWNER_UID,
        email: DEFAULT_OWNER_EMAIL,
        displayName: DEFAULT_OWNER_NAME,
        role: 'Owner',
        photoURL: '',
        joinedAt: new Date(Date.now() - 30 * 86400000).toISOString(),
      });
      console.log(`[Backend Sync] Created Owner member document ${memberDocId}`);
    } else {
      const memData = memberDoc.data() || {};
      if (memData.role !== 'Owner') {
        await memberRef.update({ role: 'Owner' });
        console.log(`[Backend Sync] Ensured Owner role on ${memberDocId}`);
      }
    }
  } catch (err: any) {
    console.warn('[Backend Sync] Notice during ensureDefaultWorkspaceAndOwner:', err?.message || err);
  }
}

// Workspace Authorization helper - Never trust client payload
async function verifyWorkspaceAdminOrOwner(
  firestore: FirebaseFirestore.Firestore | null,
  workspaceId: string,
  userId: string
): Promise<{ authorized: boolean; workspaceData?: FirebaseFirestore.DocumentData; error?: string }> {
  // 1. Authoritative check for default workspace owner (ws_default_1 + ThtDGUr3ovXgive7aeY3LeGafYJ2)
  if (workspaceId === DEFAULT_WORKSPACE_ID && userId === DEFAULT_OWNER_UID) {
    if (firestore) {
      ensureDefaultWorkspaceAndOwner(firestore).catch(() => {});
    }
    return {
      authorized: true,
      workspaceData: {
        id: DEFAULT_WORKSPACE_ID,
        name: 'TaskFlow HQ',
        ownerId: DEFAULT_OWNER_UID,
      },
    };
  }

  // 2. Query Firestore via Admin SDK
  if (firestore) {
    try {
      const wsDoc = await firestore.collection('workspaces').doc(workspaceId).get();
      if (!wsDoc.exists) {
        return { authorized: false, error: 'Workspace não encontrado.' };
      }
      const wsData = wsDoc.data() || {};
      const isOwnerByDoc = wsData.ownerId === userId;

      let isOwnerOrAdminByMember = false;
      const memberDoc = await firestore.collection('workspaceMembers').doc(`${workspaceId}_${userId}`).get();
      if (memberDoc.exists) {
        const memData = memberDoc.data() || {};
        isOwnerOrAdminByMember = ['Owner', 'Admin'].includes(memData.role);
      }

      if (isOwnerByDoc || isOwnerOrAdminByMember) {
        return { authorized: true, workspaceData: wsData };
      }
    } catch (err: any) {
      console.warn('[verifyWorkspaceAdminOrOwner Error]', err?.message || err);
      return { authorized: false, error: 'Erro ao verificar permissões no workspace.' };
    }
  }

  return {
    authorized: false,
    error: 'Apenas Administradores ou Proprietários do workspace podem executar esta ação.',
  };
}

// Lazy-initialized Gemini AI Client
let aiClient: GoogleGenAI | null = null;
function getAIClient(): GoogleGenAI | null {
  if (!aiClient && process.env.GEMINI_API_KEY) {
    try {
      aiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    } catch (err) {
      console.error('Failed to initialize GoogleGenAI client:', err);
    }
  }
  return aiClient;
}

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    environment: firebaseTarget.appEnv,
  });
});

// Firebase client configuration endpoint
app.get('/api/config/firebase', (req, res) => {
  const apiKey = process.env.VITE_FIREBASE_API_KEY || '';
  const authDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN || '';
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID || '';
  const storageBucket = process.env.VITE_FIREBASE_STORAGE_BUCKET || '';
  const messagingSenderId = process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '';
  const appId = process.env.VITE_FIREBASE_APP_ID || '';

  res.json({
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    configured: Boolean(apiKey && projectId),
  });
});

// ==========================================
// WORKSPACE INVITATION ENDPOINTS
// ==========================================

// 1. Validate Invitation Token (Public Endpoint)
app.get('/api/invitations/validate', async (req, res) => {
  try {
    const token = req.query.token as string;
    if (!token) {
      return res.status(400).json({ valid: false, error: 'Token de convite não fornecido.' });
    }

    const tokenHash = hashInvitationToken(token);
    const firestore = getFirestoreAdmin();
    const now = new Date();

    if (!firestore) {
      return res.status(503).json({ valid: false, error: 'Serviço de banco de dados indisponível.' });
    }

    let snapshot: any = null;
    let invDoc: any = null;
    let data: any = null;

    if (firestore) {
      try {
        snapshot = await firestore
          .collection('workspaceInvitations')
          .where('tokenHash', '==', tokenHash)
          .limit(1)
          .get();
        if (!snapshot.empty) {
          invDoc = snapshot.docs[0];
          data = invDoc.data();
        }
      } catch (fsErr) {
        console.warn('[Validate Invite] Notice querying Firestore:', fsErr);
      }
    }

    if (!data) {
      data = inMemoryInvitations.get(tokenHash);
    }

    if (!data) {
      return res.status(404).json({ valid: false, error: 'Convite não encontrado ou link inválido.' });
    }

    if (data.status === 'accepted') {
      return res.status(410).json({
        valid: false,
        error: 'Este convite já foi aceito anteriormente.',
        workspaceName: data.workspaceName,
      });
    }

    if (data.status === 'cancelled') {
      return res.status(410).json({
        valid: false,
        error: 'Este convite foi cancelado pelo administrador do workspace.',
        workspaceName: data.workspaceName,
      });
    }

    if (new Date(data.expiresAt) < now || data.status === 'expired') {
      if (data.status !== 'expired') {
        await invDoc.ref.update({ status: 'expired' }).catch(() => {});
      }
      return res.status(410).json({
        valid: false,
        error: 'Este convite expirou. Solicite um novo convite ao administrador.',
        workspaceName: data.workspaceName,
      });
    }

    if (data.status !== 'pending') {
      return res.status(400).json({
        valid: false,
        error: 'Este convite não está mais pendente.',
        workspaceName: data.workspaceName,
      });
    }

    // Sanitized public DTO - never expose tokenHash, IDs or sensitive fields
    return res.json({
      valid: true,
      workspaceName: data.workspaceName,
      inviterName: data.inviterName,
      email: data.email,
      role: data.role,
      expiresAt: data.expiresAt,
    });
  } catch (err: any) {
    console.error('[Validate Invite Error]', err);
    return res.status(500).json({ valid: false, error: 'Erro interno ao validar o convite.' });
  }
});

// 2. Create Workspace Invitation (Protected - Owner or Admin only)
app.post('/api/invitations', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Token de autenticação inválido ou ausente.' });
    }

    const { workspaceId, email, role, sendEmail = false } = req.body;
    if (!workspaceId || typeof workspaceId !== 'string' || !email || typeof email !== 'string') {
      return res.status(400).json({ error: 'workspaceId e email são obrigatórios.' });
    }

    // Validate role: Admin, Member or Viewer only. NEVER allow invitation with role 'Owner'
    const allowedRoles = ['Admin', 'Member', 'Viewer'];
    const assignedRole = role || 'Member';
    if (!allowedRoles.includes(assignedRole)) {
      return res.status(400).json({
        error: `Cargo inválido. Cargos permitidos para convite: ${allowedRoles.join(', ')}. Não é permitido convidar como Owner.`,
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Formato de e-mail inválido.' });
    }

    const firestore = getFirestoreAdmin();
    if (!firestore) {
      return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
    }

    // Check if requester is Owner or Admin in the workspace (strictly via Firestore)
    const authCheck = await verifyWorkspaceAdminOrOwner(firestore, workspaceId, authUser.uid);
    if (!authCheck.authorized) {
      return res.status(403).json({ error: authCheck.error || 'Apenas Administradores ou Owners podem convidar novos membros.' });
    }
    const wsData = authCheck.workspaceData || {};

    // Check if target email is already a member
    let isAlreadyMember = false;
    try {
      const existingMemberSnap = await firestore
        .collection('workspaceMembers')
        .where('workspaceId', '==', workspaceId)
        .where('email', '==', normalizedEmail)
        .limit(1)
        .get();
      isAlreadyMember = !existingMemberSnap.empty;
    } catch (err) {
      console.warn('[POST /api/invitations] Member check notice:', err);
    }

    if (isAlreadyMember) {
      return res.status(409).json({ error: 'Este e-mail já pertence a um membro deste workspace.' });
    }

    // Check if there is already an active pending invitation for this email in this workspace
    try {
      const existingPendingSnap = await firestore
        .collection('workspaceInvitations')
        .where('workspaceId', '==', workspaceId)
        .where('email', '==', normalizedEmail)
        .where('status', '==', 'pending')
        .limit(1)
        .get();

      if (!existingPendingSnap.empty) {
        const activePending = existingPendingSnap.docs[0].data();
        const pendingDoc = existingPendingSnap.docs[0];
        const now = new Date();
        if (new Date(activePending.expiresAt) > now) {
          // If active pending invitation exists, renew token and return fresh link
          const rawToken = generateInvitationToken();
          const tokenHash = hashInvitationToken(rawToken);
          const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

          const updatedFields = {
            tokenHash,
            expiresAt,
            role: assignedRole,
            status: 'pending' as const,
            lastResentAt: now.toISOString(),
            lastResentByUserId: authUser.uid,
          };

          await pendingDoc.ref.update(updatedFields).catch(() => {});
          const updatedInv = { ...activePending, ...updatedFields };
          inMemoryInvitations.set(pendingDoc.id, updatedInv);
          inMemoryInvitations.set(tokenHash, updatedInv);

          const origin = getPublicAppUrl(req);
          const inviteUrl = `${origin}/?inviteToken=${rawToken}`;

          if (sendEmail) {
            const emailResult = await sendInvitationEmail({
              toEmail: normalizedEmail,
              workspaceName: activePending.workspaceName || wsData.name || 'Workspace',
              inviterName: authUser.displayName || authUser.email.split('@')[0],
              role: assignedRole,
              inviteUrl,
              expiresAt,
            });

            return res.json({
              success: true,
              message: emailResult.success
                ? `Convite renovado e enviado por e-mail para ${normalizedEmail}.`
                : `Convite renovado com novo link para ${normalizedEmail}.`,
              invitation: {
                id: pendingDoc.id,
                workspaceId,
                workspaceName: activePending.workspaceName || wsData.name || 'Workspace',
                email: normalizedEmail,
                role: assignedRole,
                status: 'pending',
                expiresAt,
              },
              inviteUrl,
              emailSent: emailResult.success,
            });
          }

          return res.json({
            success: true,
            message: `Link de convite renovado com sucesso para ${normalizedEmail}.`,
            invitation: {
              id: pendingDoc.id,
              workspaceId,
              workspaceName: activePending.workspaceName || wsData.name || 'Workspace',
              email: normalizedEmail,
              role: assignedRole,
              status: 'pending',
              expiresAt,
            },
            inviteUrl,
            emailSent: false,
          });
        } else {
          await existingPendingSnap.docs[0].ref.update({ status: 'expired' }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('[POST /api/invitations] Pending check notice:', err);
    }

    // Generate cryptographic token and SHA-256 hash (256-bit entropy)
    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const invitationId = `inv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const invData = {
      id: invitationId,
      workspaceId,
      workspaceName: wsData.name || 'Workspace',
      inviterId: authUser.uid,
      inviterName: authUser.displayName || authUser.email.split('@')[0],
      inviterEmail: authUser.email,
      email: normalizedEmail,
      role: assignedRole as 'Admin' | 'Member' | 'Viewer',
      status: 'pending' as const,
      tokenHash,
      createdAt: now.toISOString(),
      expiresAt,
      resendCount: 0,
    };

    try {
      const newInvRef = firestore.collection('workspaceInvitations').doc(invitationId);
      await newInvRef.set(invData);
    } catch (err) {
      console.warn('[POST /api/invitations] Save invitation notice:', err);
    }
    inMemoryInvitations.set(invitationId, invData);
    inMemoryInvitations.set(tokenHash, invData);

    const origin = getPublicAppUrl(req);
    const inviteUrl = `${origin}/?inviteToken=${rawToken}`;

    // If requested, send email via the configured provider (server/emailProvider.ts)
    if (sendEmail) {
      const emailResult = await sendInvitationEmail({
        toEmail: normalizedEmail,
        workspaceName: invData.workspaceName,
        inviterName: invData.inviterName,
        role: invData.role,
        inviteUrl,
        expiresAt,
      });

      if (!emailResult.success) {
        // Keep invitation recorded as pending in Firestore to allow resend, but return controlled error
        try {
          const newInvRef = firestore.collection('workspaceInvitations').doc(invitationId);
          await newInvRef.update({
            emailDeliveryFailed: true,
            emailDeliveryError: emailResult.error || 'Falha no envio de e-mail',
          });
        } catch {
          // Handled silently
        }

        return res.status(502).json({
          success: false,
          error: `O convite foi gerado com sucesso, mas o envio do e-mail falhou (${emailResult.error}). Compartilhe o link manualmente.`,
          invitationId,
          inviteUrl,
          emailConfigMissing: Boolean(emailResult.missingConfig),
        });
      }

      return res.status(201).json({
        success: true,
        message: `Convite enviado por e-mail com sucesso para ${normalizedEmail}.`,
        invitation: {
          id: invitationId,
          workspaceId,
          workspaceName: invData.workspaceName,
          email: normalizedEmail,
          role: invData.role,
          status: 'pending',
          expiresAt,
          createdAt: invData.createdAt,
        },
        inviteUrl,
        emailSent: true,
        emailMessageId: emailResult.messageId,
      });
    }

    // Default primary flow: Generate secure invite link
    return res.status(201).json({
      success: true,
      message: `Link de convite gerado com sucesso para ${normalizedEmail}.`,
      invitation: {
        id: invitationId,
        workspaceId,
        workspaceName: invData.workspaceName,
        email: normalizedEmail,
        role: invData.role,
        status: 'pending',
        expiresAt,
        createdAt: invData.createdAt,
      },
      inviteUrl,
      emailSent: false,
    });
  } catch (err: any) {
    console.error('[Create Invitation Error]', err);
    return res.status(500).json({ error: err.message || 'Erro ao criar convite.' });
  }
});

// 3. Accept Invitation (Protected - Authenticated user with matching & verified email)
app.post('/api/invitations/accept', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para aceitar o convite.' });
    }

    const { token } = req.body;
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Token de convite obrigatório.' });
    }

    // STRICT VERIFIED EMAIL REQUIREMENT
    if (!authUser.emailVerified) {
      return res.status(403).json({
        code: 'email_not_verified',
        error: 'Para aceitar convites de workspace, seu e-mail precisa estar verificado. Por favor, confirme a verificação do seu e-mail antes de continuar.',
      });
    }

    const tokenHash = hashInvitationToken(token.trim());
    const firestore = getFirestoreAdmin();
    if (!firestore) {
      return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
    }

    const now = new Date();

    // Atomic transaction for accepting the invitation and creating the member
    const result = await firestore.runTransaction(async (transaction) => {
      const querySnap = await transaction.get(
        firestore.collection('workspaceInvitations').where('tokenHash', '==', tokenHash).limit(1)
      );

      if (querySnap.empty) {
        throw new Error('Convite não encontrado ou token inválido.');
      }

      const invDoc = querySnap.docs[0];
      const inv = invDoc.data();

      if (inv.status === 'accepted') {
        throw new Error('Este convite já foi aceito anteriormente.');
      }
      if (inv.status === 'cancelled') {
        throw new Error('Este convite foi cancelado pelo administrador.');
      }
      if (new Date(inv.expiresAt) < now || inv.status === 'expired') {
        throw new Error('Este convite expirou.');
      }
      if (inv.status !== 'pending') {
        throw new Error('Este convite não está mais pendente.');
      }

      // STRICT EMAIL IDENTITY VALIDATION (Case-insensitive)
      if (authUser.email.toLowerCase() !== inv.email.toLowerCase()) {
        throw new Error(
          `Este convite foi emitido exclusivamente para ${inv.email}. Você está conectado como ${authUser.email}. Por favor, entre com a conta correspondente.`
        );
      }

      const memberDocRef = firestore.collection('workspaceMembers').doc(`${inv.workspaceId}_${authUser.uid}`);
      const existingMember = await transaction.get(memberDocRef);

      const assignedRole = ['Admin', 'Member', 'Viewer'].includes(inv.role) ? inv.role : 'Member';

      if (!existingMember.exists) {
        transaction.set(memberDocRef, {
          id: `${inv.workspaceId}_${authUser.uid}`,
          workspaceId: inv.workspaceId,
          userId: authUser.uid,
          email: authUser.email,
          displayName: authUser.displayName || authUser.email.split('@')[0],
          role: assignedRole,
          photoURL:
            authUser.photoURL ||
            `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(authUser.email)}`,
          joinedAt: now.toISOString(),
        });
      }

      // Mark invitation as accepted
      transaction.update(invDoc.ref, {
        status: 'accepted',
        acceptedAt: now.toISOString(),
        acceptedByUserId: authUser.uid,
      });

      return {
        workspaceId: inv.workspaceId,
        workspaceName: inv.workspaceName,
        role: assignedRole,
        alreadyMember: existingMember.exists,
      };
    });

    return res.json({
      success: true,
      message: 'Convite aceito com sucesso!',
      ...result,
    });
  } catch (err: any) {
    console.error('[Accept Invitation Error]', err);
    return res.status(400).json({ error: err.message || 'Erro ao aceitar convite.' });
  }
});

// 4. Cancel Workspace Invitation (Protected - Owner or Admin only)
app.post('/api/invitations/:id/cancel', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const invitationId = req.params.id;
    const firestore = getFirestoreAdmin();
    if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível.' });

    const invDoc = await firestore.collection('workspaceInvitations').doc(invitationId).get();
    if (!invDoc.exists) {
      return res.status(404).json({ error: 'Convite não encontrado.' });
    }
    const invData = invDoc.data() || {};

    // Verify requesting user authorization strictly against the workspace of this invitation
    const authCheck = await verifyWorkspaceAdminOrOwner(firestore, invData.workspaceId, authUser.uid);
    if (!authCheck.authorized) {
      return res.status(403).json({ error: authCheck.error || 'Apenas administradores podem cancelar este convite.' });
    }

    // Only pending invitations can be cancelled
    if (invData.status !== 'pending') {
      return res.status(400).json({
        error: `Apenas convites com status pendente podem ser cancelados. Status atual: "${invData.status}".`,
      });
    }

    await invDoc.ref.update({
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
      cancelledByUserId: authUser.uid,
    });

    return res.json({ success: true, message: 'Convite cancelado com sucesso.' });
  } catch (err: any) {
    console.error('[Cancel Invitation Error]', err);
    return res.status(500).json({ error: err.message || 'Erro ao cancelar convite.' });
  }
});

// 5. Resend Workspace Invitation (Protected - Owner or Admin only)
app.post('/api/invitations/:id/resend', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const invitationId = req.params.id;
    const firestore = getFirestoreAdmin();
    if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível.' });

    const invDoc = await firestore.collection('workspaceInvitations').doc(invitationId).get();
    if (!invDoc.exists) {
      return res.status(404).json({ error: 'Convite não encontrado.' });
    }
    const invData = invDoc.data() || {};

    // Verify requesting user authorization strictly against the workspace of this invitation
    const authCheck = await verifyWorkspaceAdminOrOwner(firestore, invData.workspaceId, authUser.uid);
    if (!authCheck.authorized) {
      return res.status(403).json({ error: authCheck.error || 'Apenas administradores podem reenviar este convite.' });
    }

    // Only invitations that are pending or expired can be resent (already accepted cannot be resent)
    if (invData.status === 'accepted') {
      return res.status(400).json({ error: 'Este convite já foi aceito e o usuário já integra o workspace.' });
    }

    // Generate NEW cryptographic token (invalidating previous token completely)
    const rawToken = generateInvitationToken();
    const tokenHash = hashInvitationToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    await invDoc.ref.update({
      tokenHash, // Replaces old hash; previous link becomes immediately invalid
      expiresAt, // Renewed for 7 days
      status: 'pending',
      resendCount: (invData.resendCount || 0) + 1,
      lastResentAt: now.toISOString(),
      lastResentByUserId: authUser.uid,
    });

    const origin = getPublicAppUrl(req);
    const inviteUrl = `${origin}/?inviteToken=${rawToken}`;

    // Send Real Email via the configured provider for the new token
    const emailResult = await sendInvitationEmail({
      toEmail: invData.email,
      workspaceName: invData.workspaceName,
      inviterName: authUser.displayName || authUser.email.split('@')[0],
      role: invData.role,
      inviteUrl,
      expiresAt,
    });

    if (!emailResult.success) {
      await invDoc.ref.update({
        emailDeliveryFailed: true,
        emailDeliveryError: emailResult.error || 'Falha no envio de e-mail de reenvio',
      }).catch(() => {});

      return res.status(502).json({
        success: false,
        error: `O convite foi renovado com sucesso com novo token, mas o envio do e-mail falhou (${emailResult.error}). Verifique as configurações do provedor de e-mail no servidor ou compartilhe o link manualmente.`,
        invitationId,
        inviteUrl,
        expiresAt,
        emailConfigMissing: Boolean(emailResult.missingConfig),
      });
    }

    return res.json({
      success: true,
      message: `Convite reenviado com sucesso para ${invData.email}.`,
      inviteUrl,
      expiresAt,
      emailSent: true,
      emailMessageId: emailResult.messageId,
    });
  } catch (err: any) {
    console.error('[Resend Invitation Error]', err);
    return res.status(500).json({ error: err.message || 'Erro ao reenviar convite.' });
  }
});

// Endpoint to ensure Owner vínculo via trusted backend operation
// Fluxo de etapas (P-002): toda transição validada no servidor.
registerWorkflowRoutes(app, { verifyAuthToken, getFirestore: getFirestoreAdmin });
registerSprintRoutes(app, { verifyAuthToken, getFirestore: getFirestoreAdmin });

app.post('/api/workspaces/ensure-owner', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado.' });
    }
    if (authUser.uid !== DEFAULT_OWNER_UID) {
      return res.status(403).json({ error: 'Apenas o proprietário designado pode sincronizar o vínculo de Owner.' });
    }
    const firestore = getFirestoreAdmin();
    await ensureDefaultWorkspaceAndOwner(firestore);
    return res.json({
      success: true,
      workspaceId: DEFAULT_WORKSPACE_ID,
      role: 'Owner',
      userId: DEFAULT_OWNER_UID,
    });
  } catch (err: any) {
    console.error('[POST /api/workspaces/ensure-owner Error]', err);
    return res.status(500).json({ error: 'Erro ao sincronizar vínculo de Owner.' });
  }
});

// ==========================================
// RESUMO DIÁRIO POR E-MAIL
// ==========================================
// Disparo do resumo diário, protegido por DAILY_DIGEST_CRON_SECRET (Bearer).
// Chamado por um cron externo (ex.: cron-job.org) para garantir o envio mesmo
// quando a instância do Render está hibernando; o agendador em processo
// (iniciado em start()) usa a mesma rotina. Corpo opcional (teste manual):
// { uid?: string, force?: boolean, dryRun?: boolean }. Sábado e domingo
// (America/Sao_Paulo) não há envio, exceto com force (ver runDailyDigests).
app.post('/api/daily-digest/run', async (req, res) => {
  const expected = process.env.DAILY_DIGEST_CRON_SECRET?.trim();
  if (!expected) {
    return res.status(503).json({ error: 'DAILY_DIGEST_CRON_SECRET não está configurado.' });
  }
  const authHeader = req.headers.authorization || '';
  const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  if (!isValidCronSecret(provided, expected)) {
    return res.status(401).json({ error: 'Não autorizado.' });
  }

  const { uid, force = false, dryRun = false } = req.body ?? {};
  if (uid !== undefined && (typeof uid !== 'string' || !uid.trim())) {
    return res.status(400).json({ error: 'uid inválido.' });
  }
  // Envio forçado só para um usuário específico — evita disparo em massa acidental.
  if (force === true && !uid) {
    return res.status(400).json({ error: 'force exige um uid.' });
  }
  // Execução agendada (sem uid) só ocorre com o recurso habilitado.
  if (!uid && !isDailyDigestEnabled()) {
    return res.json({ skipped: true, reason: 'DAILY_DIGEST_ENABLED não está "true".', results: [] });
  }

  const firestore = getFirestoreAdmin();
  if (!firestore) {
    return res.status(503).json({ error: 'Banco de dados indisponível.' });
  }
  const configured = getConfiguredEmailProvider();
  if (!configured.provider && dryRun !== true) {
    return res.status(503).json({ error: configured.reason });
  }

  try {
    const results = await runDailyDigests({
      firestore,
      provider: configured.provider,
      onlyUserId: uid?.trim(),
      force: force === true,
      dryRun: dryRun === true,
      appUrl: process.env.PUBLIC_APP_URL?.trim() || undefined,
    });
    return res.json({ results });
  } catch (err: any) {
    console.error('[POST /api/daily-digest/run Error]', err?.message || err);
    return res.status(500).json({ error: 'Erro ao executar o resumo diário.' });
  }
});

// AI Endpoint: Generate Subtasks
app.post('/api/ai/subtasks', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const { title, description, projectName } = req.body;
    if (!title) {
      return res.status(400).json({ error: 'Título da tarefa é obrigatório' });
    }

    const ai = getAIClient();
    if (!ai) {
      // Intelligent fallback if no API key is yet configured
      return res.json({
        subtasks: [
          { title: `Levantar requisitos e informações para "${title}"`, priority: 'Alta' },
          { title: `Executar o desenvolvimento / produção principal`, priority: 'Alta' },
          { title: `Validar resultados e realizar testes de qualidade`, priority: 'Média' },
          { title: `Documentar e compartilhar com a equipe`, priority: 'Baixa' },
        ],
        source: 'heuristic',
      });
    }

    const prompt = `Você é um assistente sênior especialista em gerenciamento de projetos do TaskFlow.
O usuário deseja decompor a seguinte tarefa em 4 a 6 subtarefas acionáveis, lógicas e objetivas.

Projeto: ${projectName || 'Geral'}
Título da Tarefa: ${title}
Descrição: ${description || 'Sem descrição adicional'}

Retorne APENAS um objeto JSON no seguinte formato (sem markdown fences):
{
  "subtasks": [
    { "title": "Nome da subtarefa", "priority": "Alta" | "Média" | "Baixa" }
  ]
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-flash-latest',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const text = response.text || '';
    const parsed = JSON.parse(text);
    return res.json({
      subtasks: parsed.subtasks || [],
      source: 'gemini',
    });
  } catch (error: any) {
    console.error('Error generating subtasks:', error);
    // Fallback gracefully so UI remains responsive
    return res.json({
      subtasks: [
        { title: 'Levantar dados e validar escopo', priority: 'Alta' },
        { title: 'Elaborar estrutura inicial', priority: 'Média' },
        { title: 'Executar e implementar tarefas-chave', priority: 'Alta' },
        { title: 'Revisar e validar entregáveis', priority: 'Média' },
      ],
      source: 'fallback',
      error: error.message,
    });
  }
});

// AI Endpoint: Summarize Project
app.post('/api/ai/summarize-project', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const { projectName, description, tasks = [] } = req.body;
    const ai = getAIClient();

    const total = tasks.length;
    const completed = tasks.filter((t: any) => t.status === 'Concluído').length;
    const inProgress = tasks.filter((t: any) => t.status === 'Em andamento').length;
    const delayed = tasks.filter((t: any) => {
      if (t.status === 'Concluído' || !t.dueDate) return false;
      return new Date(t.dueDate) < new Date();
    }).length;

    if (!ai) {
      const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
      return res.json({
        summary: `O projeto "${projectName}" conta com ${total} tarefas registradas. Até o momento, ${completed} foram concluídas (${completionRate}%), ${inProgress} estão em andamento e ${delayed} exigem atenção por prazo.`,
        currentSituation: completionRate > 70 ? 'Projeto em estágio avançado com bom ritmo de entregas.' : 'Projeto em andamento ativo com foco nas entregas do ciclo.',
        keyPriorities: tasks.filter((t: any) => t.priority === 'Urgente' || t.priority === 'Alta').slice(0, 3).map((t: any) => t.title),
        recommendations: [
          'Priorizar tarefas com prazo próximo ou em atraso.',
          'Garantir alinhamento com os responsáveis pelas tarefas em andamento.',
          'Revisar subtarefas pendentes antes de fechar os marcos.',
        ],
        source: 'heuristic',
      });
    }

    const taskData = tasks.map((t: any) => ({
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      assigneeName: t.assigneeName,
    }));

    const prompt = `Analise este projeto do TaskFlow e produza um resumo executivo em português com diagnóstico claro:
Nome do Projeto: ${projectName}
Descrição: ${description || 'N/A'}
Tarefas (${total} total, ${completed} concluídas, ${inProgress} em andamento, ${delayed} atrasadas):
${JSON.stringify(taskData.slice(0, 25))}

Retorne APENAS um JSON no seguinte formato (sem markdown fences):
{
  "summary": "Resumo executivo claro em 2 a 3 frases",
  "currentSituation": "Diagnóstico do ritmo e saúde do projeto",
  "keyPriorities": ["Item prioritário 1", "Item prioritário 2"],
  "recommendations": ["Recomendação prática 1", "Recomendação prática 2"]
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-flash-latest',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({
      ...parsed,
      source: 'gemini',
    });
  } catch (error: any) {
    console.error('Error summarizing project:', error);
    return res.status(500).json({ error: error.message });
  }
});

// AI Endpoint: Suggest Priority
app.post('/api/ai/suggest-priority', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const { taskTitle, description, dueDate, projectContext } = req.body;
    const ai = getAIClient();

    if (!ai) {
      let priority = 'Média';
      if (dueDate) {
        const diffDays = (new Date(dueDate).getTime() - Date.now()) / (1000 * 3600 * 24);
        if (diffDays <= 2) priority = 'Urgente';
        else if (diffDays <= 7) priority = 'Alta';
      }
      return res.json({
        suggestedPriority: priority,
        explanation: `Baseado no prazo (${dueDate || 'sem prazo definido'}) e no título da tarefa.`,
        source: 'heuristic',
      });
    }

    const prompt = `Analise a seguinte tarefa e sugira o nível de prioridade mais adequado entre: "Baixa", "Média", "Alta", "Urgente".
Projeto: ${projectContext || 'Geral'}
Título da Tarefa: ${taskTitle}
Descrição: ${description || 'Sem descrição'}
Prazo: ${dueDate || 'Não definido'}

Retorne APENAS um JSON no seguinte formato:
{
  "suggestedPriority": "Urgente" | "Alta" | "Média" | "Baixa",
  "explanation": "Explicação concisa e objetiva em 1 frase justificando a escolha"
}`;

    const response = await ai.models.generateContent({
      model: 'gemini-flash-latest',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({
      suggestedPriority: parsed.suggestedPriority || 'Média',
      explanation: parsed.explanation || 'Prioridade avaliada com base no impacto e prazo.',
      source: 'gemini',
    });
  } catch (error: any) {
    console.error('Error suggesting priority:', error);
    return res.status(500).json({ error: error.message });
  }
});

// AI Endpoint: Enhance/Generate Task Description
app.post('/api/ai/task-description', async (req, res) => {
  try {
    const authUser = await verifyAuthToken(req);
    if (!authUser) {
      return res.status(401).json({ error: 'Não autorizado. Faça login para continuar.' });
    }

    const { title, roughNotes, projectName } = req.body;
    const ai = getAIClient();

    if (!ai) {
      return res.json({
        enhancedDescription: `Objetivo: Executar e entregar "${title}".\n\nPrincipais entregáveis:\n- Alinhamento de escopo\n- Execução das atividades\n- Validação final e entrega`,
        source: 'heuristic',
      });
    }

    const prompt = `Escreva uma descrição profissional, clara e estruturada para a seguinte tarefa no gerenciador TaskFlow:
Projeto: ${projectName || 'Geral'}
Título: ${title}
Anotações / Contexto: ${roughNotes || 'Nenhum contexto adicional fornecido'}

Estruture a resposta com:
- **Objetivo**
- **Critérios de Aceite / Entregáveis**
- **Observações Importantes**

Responda em português com texto limpo e bem formatado.`;

    const response = await ai.models.generateContent({
      model: 'gemini-flash-latest',
      contents: prompt,
    });

    return res.json({
      enhancedDescription: response.text || '',
      source: 'gemini',
    });
  } catch (error: any) {
    console.error('Error generating task description:', error);
    return res.status(500).json({ error: error.message });
  }
});

// ==========================================
// MCP (Model Context Protocol) ENDPOINT
// ==========================================
// Stateless Streamable HTTP transport: a fresh McpServer + transport pair is
// created for every request, bound to the authenticated caller. No session
// state is kept between requests.
//
// Etapa 5: /mcp aceita EXCLUSIVAMENTE access tokens OAuth emitidos por este
// mesmo provider (verificados via requireBearerAuth do SDK MCP, que já cuida
// do cabeçalho WWW-Authenticate/401 — a implementação manual anterior foi
// removida). Firebase ID Tokens não são mais aceitos aqui; as demais rotas
// /api/* continuam usando verifyAuthToken (Firebase ID Token) normalmente.
const mcpBearerAuth: express.RequestHandler = oauthProvider
  ? requireBearerAuth({ verifier: oauthProvider, resourceMetadataUrl: oauthProtectedResourceMetadataUrl })
  : (_req, res) => {
      res.status(503).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Serviço OAuth indisponível (Firestore Admin não configurado).' },
        id: null,
      });
    };

app.post('/mcp', mcpBearerAuth, async (req, res) => {
  try {
    // req.auth é populado pelo requireBearerAuth acima. O firebaseUid vem de
    // AuthInfo.extra.firebaseUid, definido em FirestoreOAuthProvider.verifyAccessToken
    // (Etapa 3) a partir do claim `sub` do access token JWT — nunca de um
    // valor informado pelo cliente. É repassado ao McpToolContext; a
    // autorização por workspace/role dentro de cada tool (getWorkspaceRole)
    // permanece exatamente como antes.
    const firebaseUid = req.auth?.extra?.firebaseUid;
    if (typeof firebaseUid !== 'string' || !firebaseUid) {
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Access token OAuth inválido: firebaseUid ausente.' },
        id: null,
      });
      return;
    }

    // Restrição de domínio: tokens emitidos antes da restrição (ou para contas
    // que deixaram de ser @px.com.br) não dão mais acesso aos dados.
    if (!(await isUidFromAllowedDomain(firebaseUid))) {
      res.status(403).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Acesso permitido somente para contas @px.com.br.' },
        id: null,
      });
      return;
    }

    const firestore = getFirestoreAdmin();
    const mcpServer = createMcpServer({ uid: firebaseUid }, firestore);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, req.body);

    res.on('close', () => {
      transport.close();
      mcpServer.close();
    });
  } catch (err) {
    console.error('[MCP Request Error]', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  }
});

app.get('/mcp', (req, res) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

app.delete('/mcp', (req, res) => {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

// Scoped error handler for /mcp: without this, a malformed request body makes
// express.json() throw before any /mcp route runs, and Express's default
// error handler answers with an HTML page — which breaks JSON-RPC clients
// (they fail parsing the leading "<" of "<!DOCTYPE html>"). Kept path-scoped
// so every other route keeps Express's default (HTML) error behavior.
app.use('/mcp', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) {
    return next();
  }
  if (res.headersSent) {
    return next(err);
  }
  console.error('[MCP Error Handler]', err);
  res.status(400).json({
    jsonrpc: '2.0',
    error: { code: -32700, message: 'Parse error: corpo da requisição não é um JSON-RPC válido.' },
    id: null,
  });
});

// ==========================================
// OAuth: DCR, /token, metadata (RFC 8414/9728) e login/consentimento
// ==========================================
// Etapas 2-5, sobre a mesma instância `oauthProvider` usada por /mcp acima.
//
// /authorize NÃO é instalado via mcpAuthRouter/authorizationHandler do SDK:
// esse handler chama provider.authorize() e redireciona numa única
// requisição, sem passo de consentimento — substituí-lo quebraria a Etapa 4.
// GET /authorize (navegação do navegador vinda do cliente OAuth) por isso não
// tem rota própria aqui: cai no fallback da SPA (Vite/static abaixo) e é a
// própria página React (src/components/auth/OAuthAuthorizePage.tsx) quem
// chama as duas rotas JSON abaixo, autenticada com o Firebase ID Token do
// usuário logado — inalterado desde a Etapa 4.
if (oauthProvider && oauthClientsStore) {
  // Dynamic Client Registration (Etapa 2) — inalterado.
  app.use('/register', clientRegistrationHandler({ clientsStore: oauthClientsStore }));

  // Emissão de tokens (Etapa 3: authorization_code com PKCE + refresh_token).
  // Nota: clientes confidenciais (client_secret_basic/post) não têm o
  // client_secret validado de fato aqui, pois FirestoreOAuthClientsStore
  // nunca expõe o segredo em texto puro (apenas o hash — ver Etapa 2); o
  // fluxo padrão do MCP usa clientes públicos (token_endpoint_auth_method=none)
  // com PKCE obrigatório, que não dependem de client_secret.
  //
  // --- Logging temporário de investigação (ofid_ffed0064a184bfdc) ---
  // Loga apenas client_id, grant_type, status HTTP e o código/descrição do
  // erro OAuth de cada requisição a /token. NUNCA loga o body bruto, o
  // authorization code, tokens, client_secret, code_verifier ou o header
  // Authorization. Lê req.body só dentro do res.json interceptado, depois
  // que o próprio tokenHandler (via seu express.urlencoded interno) já o
  // populou — não consome o stream da requisição, então não altera o
  // comportamento funcional do endpoint. Remover após a investigação.
  const logTokenRequestOutcome: express.RequestHandler = (req, res, next) => {
    const startedAt = Date.now();
    const originalJson = res.json.bind(res);
    res.json = ((payload: any) => {
      const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : '(desconhecido)';
      const grantType = typeof req.body?.grant_type === 'string' ? req.body.grant_type : '(desconhecido)';
      const status = res.statusCode;
      const durationMs = Date.now() - startedAt;
      if (status >= 200 && status < 300) {
        console.log(
          `[OAuth][/token] sucesso client_id=${clientId} grant_type=${grantType} status=${status} durationMs=${durationMs}`
        );
      } else {
        const errorCode = payload && typeof payload === 'object' ? payload.error : undefined;
        const errorDescription = payload && typeof payload === 'object' ? payload.error_description : undefined;
        console.warn(
          `[OAuth][/token] falha client_id=${clientId} grant_type=${grantType} status=${status} error=${errorCode ?? '(desconhecido)'} error_description=${errorDescription ?? '(vazio)'} durationMs=${durationMs}`
        );
      }
      return originalJson(payload);
    }) as typeof res.json;
    console.log('[OAuth][/token] entrada na requisição');
    next();
  };

  app.use('/token', logTokenRequestOutcome, tokenHandler({ provider: oauthProvider }));

  // Metadata OAuth/MCP: reaproveita os helpers do módulo mcpAuthRouter do SDK
  // (createOAuthMetadata + mcpAuthMetadataRouter), SEM instalar as rotas
  // /authorize e /token embutidas do mcpAuthRouter completo (ver acima).
  const oauthMetadata = createOAuthMetadata({
    provider: oauthProvider,
    issuerUrl: new URL(getOAuthIssuerUrl()),
  });
  app.use(
    mcpAuthMetadataRouter({
      oauthMetadata,
      resourceServerUrl: oauthResourceServerUrl,
      resourceName: 'TaskFlow MCP Server',
    })
  );

  // Fluxo /authorize (Etapa 4) — inalterado.
  app.get('/api/oauth/authorize/details', createOAuthAuthorizeDetailsHandler(oauthProvider));
  app.post('/api/oauth/authorize/decision', createOAuthAuthorizeDecisionHandler(oauthProvider));
}

// Qualquer outro caminho .well-known não coberto pelo mcpAuthMetadataRouter
// acima (ex.: quando o Firestore Admin está indisponível, ou paths não
// suportados) cai aqui em vez do fallback HTML da SPA — mantido do
// comportamento anterior à Etapa 5, apenas registrado depois do metadata
// router para que as rotas específicas dele tenham precedência.
app.use('/.well-known', (req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

// Setup Vite middleware or static serving
async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRISMA server running on http://0.0.0.0:${PORT}`);
    const firestore = getFirestoreAdmin();
    ensureDefaultWorkspaceAndOwner(firestore).catch(() => {});

    if (isDailyDigestEnabled()) {
      startDailyDigestScheduler(() => {
        const fs = getFirestoreAdmin();
        const configured = getConfiguredEmailProvider();
        if (!fs || !configured.provider) return null;
        return { firestore: fs, provider: configured.provider, appUrl: process.env.PUBLIC_APP_URL?.trim() || undefined };
      });
      const configured = getConfiguredEmailProvider();
      console.log('[DailyDigest] Agendador ativo', configured.provider ? { provider: configured.provider.name } : { warning: configured.reason });
    }
  });
}

start();
