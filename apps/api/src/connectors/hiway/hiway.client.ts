import { Injectable } from '@nestjs/common';
import * as oidc from 'openid-client';
import type { HiwayInvoice, HiwayTransaction } from './hiway.js';

const MCP_URL = 'https://mcp.hiway.fr/users';
/** Serveur d'autorisation annoncé par le serveur MCP (/.well-known/oauth-protected-resource/users). */
const ISSUER = new URL('https://cognito-idp.eu-west-2.amazonaws.com/eu-west-2_3FiYMcTH9');
const TIMEOUT = 20_000;
/** Garde-fou : 100 opérations par page. */
const MAX_PAGES = 100;

/** Hiway refuse l'accès (jeton expiré ou retiré) : l'utilisateur doit se reconnecter. */
export class HiwayDenied extends Error {
  /** L'inscription de l'appli elle-même n'est plus reconnue : il faudra la refaire. */
  constructor(
    message: string,
    readonly unknownClient = false,
  ) {
    super(message);
  }
}

export type Flow = { state: string; verifier: string };
type Company = { id: string; type: string };

/** Hiway refuse l'application, ou seulement le jeton (par opposition à une panne passagère). */
const BAD_CLIENT = ['invalid_client', 'unauthorized_client'];
const DENIED = ['invalid_grant', ...BAD_CLIENT];

/**
 * Accès à Hiway par son serveur MCP : le seul accès qu'il propose (portal.hiway.fr/developer).
 * Lecture seule. OAuth « code » avec PKCE, sans secret d'application.
 */
@Injectable()
export class HiwayClient {
  /** Inscrit l'appli pour cette adresse de retour ; renvoie son identifiant client. */
  async register(redirectUri: string): Promise<string> {
    const config = await oidc.dynamicClientRegistration(
      ISSUER,
      {
        client_name: 'freelance-pilot',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: 'openid',
      },
      oidc.None(),
    );
    return config.clientMetadata().client_id;
  }

  private config(clientId: string) {
    return oidc.discovery(ISSUER, clientId, undefined, oidc.None());
  }

  newFlow(): Flow {
    return { state: oidc.randomState(), verifier: oidc.randomPKCECodeVerifier() };
  }

  async authorizeUrl(clientId: string, redirectUri: string, flow: Flow): Promise<string> {
    return oidc
      .buildAuthorizationUrl(await this.config(clientId), {
        redirect_uri: redirectUri,
        scope: 'openid',
        state: flow.state,
        code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
        code_challenge_method: 'S256',
        resource: MCP_URL,
      })
      .toString();
  }

  /** Échange la réponse de Hiway contre un jeton de renouvellement. */
  async exchange(clientId: string, callbackUrl: URL, flow: Flow): Promise<string> {
    const tokens = await oidc.authorizationCodeGrant(
      await this.config(clientId),
      callbackUrl,
      { pkceCodeVerifier: flow.verifier, expectedState: flow.state },
      { resource: MCP_URL },
    );
    if (!tokens.refresh_token) throw new Error('Hiway n’a pas donné de jeton de renouvellement');
    return tokens.refresh_token;
  }

  /** Retire l'accès chez Hiway. */
  async revoke(clientId: string, refreshToken: string) {
    await oidc.tokenRevocation(await this.config(clientId), refreshToken);
  }

  /** Accès d'une heure ; refreshToken n'est donné que si Hiway l'a remplacé. */
  async refresh(clientId: string, refreshToken: string): Promise<{ accessToken: string; refreshToken?: string }> {
    try {
      const t = await oidc.refreshTokenGrant(await this.config(clientId), refreshToken);
      return { accessToken: t.access_token, refreshToken: t.refresh_token };
    } catch (e) {
      if (e instanceof oidc.ResponseBodyError && DENIED.includes(e.error))
        throw new HiwayDenied(e.message, BAD_CLIENT.includes(e.error));
      throw e;
    }
  }

  /**
   * Toutes les opérations bancaires et factures de la société principale. invoices : l'erreur,
   * si seules les factures sont en échec, pour ne pas perdre les opérations.
   */
  async read(accessToken: string): Promise<{ transactions: HiwayTransaction[]; invoices: HiwayInvoice[] | Error }> {
    const tool = await this.session(accessToken);
    const companies = await tool('list_companies', {});
    const company = Array.isArray(companies)
      ? (companies as Company[]).find((c) => c.type === 'DEFAULT')
      : undefined;
    if (!company) throw new Error('Aucune société principale chez Hiway');
    const all = async <T extends { id: string }>(name: string, field: string): Promise<T[]> => {
      const found = new Map<string, T>();
      let offset = 0;
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = (await tool(name, { companyId: company.id, offset })) as Record<string, unknown>;
        const items = r?.[field];
        if (typeof r?.count !== 'number' || !Array.isArray(items)) throw new Error(`Réponse Hiway inattendue (${name})`);
        for (const t of items as T[]) found.set(t.id, t);
        offset += items.length;
        if (offset >= r.count) return [...found.values()];
        if (!items.length) break;
      }
      // Une liste incomplète ferait passer des éléments pour absents de Hiway.
      throw new Error(`Liste Hiway incomplète (${name})`);
    };
    return {
      transactions: await all<HiwayTransaction>('list_transactions', 'transactions'),
      invoices: await all<HiwayInvoice>('list_invoices', 'invoices').catch((e: Error) => e),
    };
  }

  /** Ouvre une session MCP ; renvoie de quoi appeler un outil. */
  private async session(accessToken: string) {
    let id = 0;
    let sessionId: string | null = null;
    let version: string | null = null;
    const send = async (method: string, params?: object, notification = false): Promise<unknown> => {
      const current = ++id;
      const res = await fetch(MCP_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(TIMEOUT),
        redirect: 'error',
        headers: {
          authorization: `Bearer ${accessToken}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(sessionId ? { 'mcp-session-id': sessionId } : {}),
          ...(version ? { 'mcp-protocol-version': version } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notification ? {} : { id: current }) }),
      });
      sessionId = res.headers.get('mcp-session-id') ?? sessionId;
      const text = await res.text();
      if (res.status === 401) throw new HiwayDenied('Accès refusé par Hiway');
      if (!res.ok) throw new Error(`Hiway : ${method} a répondu ${res.status}`);
      if (notification) return null;
      const answer = messages(text, res.headers.get('content-type') ?? '').find((m) => m.id === current);
      if (!answer || answer.error) throw new Error(`Hiway : ${method} en échec (${answer?.error?.message ?? 'sans réponse'})`);
      return answer.result;
    };
    const init = (await send('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'freelance-pilot', version: '1.0.0' },
    })) as { protocolVersion: string };
    version = init.protocolVersion;
    await send('notifications/initialized', undefined, true);

    return async (name: string, args: object): Promise<unknown> => {
      const r = (await send('tools/call', { name, arguments: args })) as {
        isError?: boolean;
        content?: { type: string; text?: string }[];
      };
      const text = r.content?.find((c) => c.type === 'text')?.text;
      if (r.isError || !text) throw new Error(`Hiway : ${name} en échec`);
      return JSON.parse(text) as unknown;
    };
  }
}

type Message = { id?: number; result?: unknown; error?: { message?: string } };

/** Messages JSON-RPC d'une réponse, en JSON ou en flux d'événements (SSE). */
export function messages(text: string, contentType: string): Message[] {
  if (!contentType.includes('text/event-stream')) return [JSON.parse(text) as Message];
  return text
    .split(/\r?\n\r?\n/)
    .map((event) =>
      event
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n'),
    )
    .filter(Boolean)
    .map((data) => JSON.parse(data) as Message);
}
