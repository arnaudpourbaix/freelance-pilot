import { Controller, Delete, Get, HttpCode, Logger, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthConfig } from '../../auth/auth.config.js';
import { UserId } from '../../auth/auth.decorators.js';
import { clearCookie, readCookie, setCookie } from '../../auth/cookies.js';
import { RateLimit } from '../../auth/rate-limit.js';
import type { Flow } from './hiway.client.js';
import { HiwayService } from './hiway.service.js';

/** Cookie de la connexion en cours, 10 minutes. */
const FLOW_COOKIE = 'hiway_flow';
const FLOW_PATH = '/api/connectors/hiway';
const FLOW_MAX_AGE = 10 * 60_000;

type Pending = Flow & { userId: number; clientId: string };

/** Connecteur Hiway, réservé au titulaire du compte : aucune route n'est @Shared(). */
@Controller('connectors/hiway')
export class HiwayController {
  private readonly logger = new Logger(HiwayController.name);

  constructor(
    private readonly hiway: HiwayService,
    private readonly config: AuthConfig,
  ) {}

  private back(res: Response, result: 'connected' | 'failed') {
    const url = new URL('/finances/operations', this.config.appUrl);
    url.searchParams.set('hiway', result);
    res.redirect(url.toString());
  }

  @Get()
  status(@UserId() userId: number) {
    return this.hiway.status(userId);
  }

  /** Navigation du navigateur : redirige vers la connexion Hiway. */
  @RateLimit({ limit: 20, ttl: 60_000 })
  @Get('connect')
  async connect(@UserId() userId: number, @Res() res: Response) {
    try {
      const { url, flow, clientId } = await this.hiway.start();
      const pending: Pending = { ...flow, clientId, userId };
      setCookie(res, FLOW_COOKIE, Buffer.from(JSON.stringify(pending)).toString('base64url'), {
        secure: this.config.secure,
        path: FLOW_PATH,
        maxAge: FLOW_MAX_AGE,
      });
      res.redirect(url);
    } catch (e) {
      this.logger.error('Connexion Hiway impossible', e as Error);
      this.back(res, 'failed');
    }
  }

  @Get('callback')
  async callback(@UserId() userId: number, @Req() req: Request, @Res() res: Response) {
    const pending = this.readPending(req);
    clearCookie(res, FLOW_COOKIE, { secure: this.config.secure, path: FLOW_PATH });
    if (!pending || pending.userId !== userId) return this.back(res, 'failed');
    try {
      await this.hiway.finish(userId, pending.clientId, pending, new URL(req.originalUrl, this.config.appUrl).search);
    } catch (e) {
      this.logger.warn(`Connexion Hiway refusée : ${(e as Error).message}`);
      return this.back(res, 'failed');
    }
    this.back(res, 'connected');
  }

  @RateLimit({ limit: 20, ttl: 60_000 })
  @Post('sync')
  @HttpCode(200)
  sync(@UserId() userId: number) {
    return this.hiway.sync(userId);
  }

  @Delete()
  @HttpCode(204)
  disconnect(@UserId() userId: number) {
    return this.hiway.disconnect(userId);
  }

  private readPending(req: Request): Pending | null {
    try {
      const p = JSON.parse(
        Buffer.from(readCookie(req, FLOW_COOKIE) ?? '', 'base64url').toString(),
      ) as Partial<Pending>;
      return typeof p.state === 'string' &&
        typeof p.verifier === 'string' &&
        typeof p.clientId === 'string' &&
        typeof p.userId === 'number'
        ? (p as Pending)
        : null;
    } catch {
      return null;
    }
  }
}
