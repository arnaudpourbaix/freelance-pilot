import { Group, Stack, Text, UnstyledButton, useComputedColorScheme } from '@mantine/core'
import { useState } from 'react'

/**
 * Teintes des catégories, dans un ordre fixe (validé pour les daltonismes, clair et sombre) ;
 * au-delà de 7 catégories, les plus petites sont regroupées dans « Autres », en gris.
 */
const HUES = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
}
const OTHER = { light: '#8c8c8c', dark: '#8a8a8a' }
const MAX = HUES.light.length

/** Arrondi à l'euro supérieur, au centime près. */
const money = (n: number) => `${Math.ceil(Math.round(n * 100) / 100).toLocaleString('fr-FR')} €`
const percent = (x: number) => `${(x * 100).toLocaleString('fr-FR', { maximumFractionDigits: x < 0.1 ? 1 : 0 })} %`

export type Slice = { category: string; amount: number }

/**
 * Anneau de répartition par catégorie, avec la liste des catégories à côté : nom, montant
 * et part. Survoler une part ou une ligne la met en avant ; le centre affiche son détail.
 */
export function CategoryDonut({ slices, total: totalLabel }: { slices: Slice[]; total: string }) {
  const scheme = useComputedColorScheme('light')
  const [active, setActive] = useState<string | null>(null)
  const sorted = slices.filter((s) => s.amount > 0).sort((a, b) => b.amount - a.amount)
  const shown =
    sorted.length > MAX + 1
      ? [...sorted.slice(0, MAX), { category: 'Autres', amount: sorted.slice(MAX).reduce((t, s) => t + s.amount, 0) }]
      : sorted
  const color = (i: number) => (i < MAX ? HUES[scheme][i] : OTHER[scheme])
  const total = shown.reduce((t, s) => t + s.amount, 0)
  if (total <= 0)
    return (
      <Text size="sm" c="dimmed">
        Aucune dépense prévue sur cette période.
      </Text>
    )

  // Anneau en traits de cercle : chaque part est un arc, séparé du suivant par 2 px de fond.
  const R = 74
  const C = 2 * Math.PI * R
  const gap = shown.length > 1 ? 2 : 0
  const lengths = shown.map((s) => (s.amount / total) * C)
  const arcs = shown.map((s, i) => ({
    ...s,
    i,
    dash: Math.max(0.5, lengths[i] - gap),
    offset: lengths.slice(0, i).reduce((t, l) => t + l, 0),
  }))
  const focus = shown.find((s) => s.category === active)

  return (
    <Group align="center" gap="xl" wrap="wrap">
      <svg
        viewBox="0 0 200 200"
        width={200}
        height={200}
        role="img"
        aria-label={`Répartition par catégorie : ${shown.map((s) => `${s.category} ${percent(s.amount / total)}`).join(', ')}`}
        style={{ flex: 'none' }}
      >
        <g transform="rotate(-90 100 100)">
          {arcs.map((a) => (
            <circle
              key={a.category}
              cx={100}
              cy={100}
              r={R}
              fill="none"
              stroke={color(a.i)}
              strokeWidth={active === a.category ? 34 : 28}
              strokeDasharray={`${a.dash} ${C - a.dash}`}
              strokeDashoffset={-a.offset}
              opacity={active && active !== a.category ? 0.35 : 1}
              style={{ cursor: 'pointer', transition: 'stroke-width 120ms, opacity 120ms' }}
              onMouseEnter={() => setActive(a.category)}
              onMouseLeave={() => setActive(null)}
              onClick={() => setActive(active === a.category ? null : a.category)}
            />
          ))}
        </g>
        <text pointerEvents="none" x={100} y={92} textAnchor="middle" fontSize={11} fill="var(--mantine-color-dimmed)">
          {focus ? focus.category.slice(0, 22) : totalLabel}
        </text>
        <text
          pointerEvents="none"
          x={100}
          y={112}
          textAnchor="middle"
          fontSize={17}
          fontWeight={700}
          fill="var(--mantine-color-text)"
        >
          {money(focus ? focus.amount : total)}
        </text>
        {focus && (
          <text
            pointerEvents="none"
            x={100}
            y={130}
            textAnchor="middle"
            fontSize={11}
            fill="var(--mantine-color-dimmed)"
          >
            {percent(focus.amount / total)}
          </text>
        )}
      </svg>
      <Stack gap={2} style={{ flex: '1 1 220px', minWidth: 0, maxWidth: 460 }}>
        {shown.map((s, i) => (
          <UnstyledButton
            key={s.category}
            onMouseEnter={() => setActive(s.category)}
            onMouseLeave={() => setActive(null)}
            onClick={() => setActive(active === s.category ? null : s.category)}
            px={6}
            py={3}
            style={{
              borderRadius: 4,
              background: active === s.category ? 'var(--mantine-color-default-hover)' : undefined,
            }}
          >
            <Group gap="xs" wrap="nowrap">
              <span
                aria-hidden
                style={{ width: 10, height: 10, borderRadius: 2, background: color(i), flex: 'none' }}
              />
              <Text size="sm" style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {s.category}
              </Text>
              <Text size="sm" fw={500} style={{ whiteSpace: 'nowrap' }}>
                {money(s.amount)}
              </Text>
              <Text size="sm" c="dimmed" w={48} ta="right" style={{ whiteSpace: 'nowrap' }}>
                {percent(s.amount / total)}
              </Text>
            </Group>
          </UnstyledButton>
        ))}
      </Stack>
    </Group>
  )
}
