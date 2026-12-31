import { SAVINGS_CATEGORIES, savingsFlows } from './savings.js';

const twelve = (x: number) => Array<number>(12).fill(x);
const planned = { savings: twelve(900), lifeInsurance: twelve(100), per: twelve(50) };
const op = (date: string, amount: number, category: string | null = SAVINGS_CATEGORIES.savings) => ({ date, amount, category });

describe('épargne versée d’après les relevés', () => {
  it('prend le réel des mois couverts, le prévu avant et après', () => {
    const { flows, actual } = savingsFlows(
      planned,
      [op('2026-04-01', -250), op('2026-04-30', -250), op('2026-06-01', -500), op('2026-04-10', -80, 'Courses')],
      2026,
      '2026-02-15',
      '2026-06-10',
    );
    // Février et juin incomplets : le plus grand des deux. Mars et mai : rien versé.
    expect(flows.savings).toEqual([900, 900, 0, 500, 0, 900, 900, 900, 900, 900, 900, 900]);
    expect(actual).toEqual(['savings']);
    // Sans opération classée, le prévu reste.
    expect(flows.per).toEqual(planned.per);
  });

  it('compte un retrait en négatif', () => {
    const { flows } = savingsFlows(planned, [op('2026-03-05', 1000), op('2026-04-05', 300)], 2026, '2026-01-01', '2026-04-10');
    expect(flows.savings.slice(0, 5)).toEqual([900, 0, -1000, -300, 900]);
  });

  it('ignore les autres années', () => {
    expect(savingsFlows(planned, [op('2025-03-05', -100)], 2026, '2025-01-01', '2026-04-10')).toEqual({ flows: planned, actual: [] });
  });
});
