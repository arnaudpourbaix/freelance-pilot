import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { type Http, signIn } from './auth.js';

const twelve = (x: number) => Array<number>(12).fill(x);

describe('Comptes du foyer (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let other: Http;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    http = await signIn(app, 'savings');
    other = await signIn(app, 'savings-other');
  });

  afterAll(async () => {
    await app.close();
  });

  it('rend des soldes vides sans saisie', async () => {
    const res = await http().get('/finance/savings?year=2027').expect(200);
    expect(res.body).toEqual({
      current: { year: 2027, checking: null, savings: null, lifeInsurance: null, per: null, transfers: twelve(0) },
      previous: { year: 2026, checking: null, savings: null, lifeInsurance: null, per: null, transfers: twelve(0) },
    });
  });

  it('enregistre les soldes et les virements, et rend l’année précédente', async () => {
    await http()
      .put('/finance/savings/2026')
      .send({ checking: -150, savings: 18_000, lifeInsurance: 40_000, per: null, transfers: twelve(500) })
      .expect(200);
    await http().put('/finance/savings/2027').send({ savings: 25_000 }).expect(200);
    const { body } = await http().get('/finance/savings?year=2027').expect(200);
    expect(body.current).toEqual({
      year: 2027,
      checking: null,
      savings: 25_000,
      lifeInsurance: null,
      per: null,
      transfers: twelve(0),
    });
    expect(body.previous).toEqual({
      year: 2026,
      checking: -150,
      savings: 18_000,
      lifeInsurance: 40_000,
      per: null,
      transfers: twelve(500),
    });
  });

  it('refuse des montants invalides', async () => {
    await http().put('/finance/savings/2026').send({ savings: -1 }).expect(400);
    await http().put('/finance/savings/2026').send({ checking: 1.5 }).expect(400);
    await http().put('/finance/savings/2026').send({ transfers: [1, 2] }).expect(400);
    await http()
      .put('/finance/savings/2026')
      .send({ transfers: [...twelve(0).slice(1), -5] })
      .expect(400);
  });

  it('garde les comptes de chacun', async () => {
    const { body } = await other().get('/finance/savings?year=2027').expect(200);
    expect(body.previous.savings).toBeNull();
  });
});
