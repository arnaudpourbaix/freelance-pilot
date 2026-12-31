import { Alert, Badge, Card, Center, Group, Loader, Stack, Text, Title } from '@mantine/core'
import { useRecurring, type RecurringPayment } from '../../finance.ts'
import { money } from './categories.ts'

const frenchDay = (d: string) => d.split('-').reverse().join('/')

function Row({ r, divider }: { r: RecurringPayment; divider: boolean }) {
  return (
    <Group
      justify="space-between"
      wrap="nowrap"
      gap="md"
      py={8}
      style={{ borderTop: divider ? '1px solid var(--mantine-color-default-border)' : undefined }}
    >
      <div style={{ minWidth: 0 }}>
        <Group gap="xs">
          <Text size="sm" fw={500} style={{ overflowWrap: 'anywhere' }}>
            {r.supplier}
          </Text>
          <Badge color={r.category ? 'gray' : 'orange'} variant="light" style={{ textTransform: 'none' }}>
            {r.category ?? 'À classer'}
          </Badge>
        </Group>
        <Text size="xs" c="dimmed">
          {r.payments.length} paiements depuis le {frenchDay(r.first)}, dernier le {frenchDay(r.last)} (
          {money(r.payments[r.payments.length - 1].amount)})
        </Text>
        {r.active && r.increase && (
          <Text size="xs" c="orange.8" fw={500}>
            En hausse : {money(r.increase.from)} → {money(r.increase.to)} le {frenchDay(r.increase.since)}
          </Text>
        )}
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <Text size="sm" fw={500} c={r.active ? undefined : 'dimmed'}>
          {money(r.monthly)} / mois
        </Text>
        {r.active && (
          <Text size="xs" c="dimmed">
            {money(Math.round(r.monthly * 12))} / an
          </Text>
        )}
      </div>
    </Group>
  )
}

/** Paiements qui reviennent chaque mois sur le compte du foyer : hausses, et doublons possibles. */
export function RecurringPayments() {
  const { data, isPending, isError, error } = useRecurring()
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  const active = data.items.filter((r) => r.active)
  const stopped = data.items.filter((r) => !r.active)
  if (!data.items.length)
    return (
      <Text c="dimmed" size="sm">
        Aucun paiement mensuel reconnu : il faut au moins trois mois de relevés.
      </Text>
    )
  return (
    <Stack gap="md">
      <Text size="sm">
        <Text span inherit fw={600}>
          {money(data.monthly)} par mois
        </Text>
        , soit {money(Math.round(data.monthly * 12))} par an, pour {active.length} paiement
        {active.length > 1 ? 's' : ''} en cours. Sur les douze mois avant le dernier relevé (
        {frenchDay(data.lastDay!)}).
      </Text>
      {data.overlaps.length > 0 && (
        <Alert color="blue" title="À comparer">
          {data.overlaps.map((o) => (
            <Text size="sm" key={`${o.label}-${o.monthly}`}>
              {o.label} : {o.count} abonnements, {money(o.monthly)} par mois
              {o.suppliers.length > 1 || o.suppliers[0] !== o.label ? ` (${o.suppliers.join(', ')})` : ''}
            </Text>
          ))}
        </Alert>
      )}
      <Card withBorder py={0}>
        {active.map((r, i) => (
          <Row key={`${r.supplier}-${r.first}-${r.monthly}-${i}`} r={r} divider={i > 0} />
        ))}
      </Card>
      {stopped.length > 0 && (
        <Stack gap="xs">
          <Title order={5}>Plus prélevés</Title>
          <Card withBorder py={0}>
            {stopped.map((r, i) => (
              <Row key={`${r.supplier}-${r.first}-${r.monthly}-${i}`} r={r} divider={i > 0} />
            ))}
          </Card>
        </Stack>
      )}
    </Stack>
  )
}
