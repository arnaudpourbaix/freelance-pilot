import { Alert, Badge, Card, Center, Loader, Select, Stack, Table, Text, Title } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { Fragment } from 'react'
import { MONTHS, useInvoices, useSetWorkMonth, type InvoiceState, type InvoiceView } from '../../finance.ts'
import { today } from '../../format.ts'
import { useCanWrite } from '../../sharing.ts'
import { money } from './categories.ts'
import { useYear } from './useYear.ts'

const STATES: Record<InvoiceState, { label: string; color: string }> = {
  PAID: { label: 'Encaissé', color: 'teal' },
  WAITING: { label: 'En attente', color: 'blue' },
  LATER: { label: 'À facturer', color: 'gray' },
  GAP: { label: 'Écart', color: 'orange' },
  MISSING: { label: 'Pas de facture', color: 'red' },
  OVERDUE: { label: 'En retard', color: 'red' },
}

const day = (d: string) => d.split('-').reverse().join('/')

/** Mois pas encore fini : rien à facturer pour l'instant. */
const unfinished = (year: number, month: number) =>
  today() < (month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`)

const payment = (i: InvoiceView) =>
  i.settledOn
    ? `encaissée le ${day(i.settledOn)}`
    : i.isPaid
      ? 'payée'
      : `${i.overdue ? 'en retard depuis le' : 'échéance le'} ${day(i.dueOn)}`

/** Mois proposés pour une facture : celui de son émission et les cinq d'avant, plus l'actuel. */
function workMonths(i: InvoiceView) {
  const issued = Number(i.issuedOn.slice(0, 4)) * 12 + Number(i.issuedOn.slice(5, 7)) - 1
  const current = i.work.year * 12 + i.work.month - 1
  const all = new Set([current, ...Array.from({ length: 6 }, (_, k) => issued - k)])
  return [...all]
    .sort((a, b) => b - a)
    .map((m) => ({ value: `${Math.floor(m / 12)}-${(m % 12) + 1}`, label: `${MONTHS[m % 12]} ${Math.floor(m / 12)}` }))
}

/** Page Factures : dans le menu seulement si un connecteur en a donné. */
export function InvoicesPage() {
  const [year] = useYear()
  return (
    <Stack>
      <Title order={2}>Factures {year}</Title>
      <Invoices year={year} />
    </Stack>
  )
}

/** Factures émises, face au travail du calendrier, mois travaillé par mois travaillé. */
function Invoices({ year }: { year: number }) {
  const { data, isPending, isError, error } = useInvoices(year, true)
  const setWorkMonth = useSetWorkMonth()
  const canWrite = useCanWrite('operations')
  if (isPending)
    return (
      <Center p="xl">
        <Loader />
      </Center>
    )
  if (isError) return <Alert color="red">{error.message}</Alert>
  if (!data.months.length)
    return (
      <Text c="dimmed" size="sm">
        {data.tracked
          ? `Aucune facture connue pour le travail de ${year}.`
          : 'Aucune facture connue : elles viennent d’un connecteur, à relier sur le compte pro de la page Opérations.'}
      </Text>
    )
  const move = (i: InvoiceView, value: string | null) => {
    if (!value) return
    const [y, month] = value.split('-').map(Number)
    setWorkMonth.mutate(
      { id: i.id, year: y, month },
      { onError: (err) => notifications.show({ color: 'red', message: err.message }) },
    )
  }
  return (
    <Stack gap="xs">
      <Card withBorder p={0}>
        <Table.ScrollContainer minWidth={560}>
          <Table verticalSpacing={6}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Mois travaillé</Table.Th>
                <Table.Th ta="right">Travail HT</Table.Th>
                <Table.Th ta="right">Facturé HT</Table.Th>
                <Table.Th ta="right">Écart</Table.Th>
                <Table.Th>État</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.months.map((m) => {
                const gap = Math.round((m.invoiced - m.expected) * 100) / 100
                return (
                  <Fragment key={m.month}>
                    <Table.Tr>
                      <Table.Td fw={500}>{MONTHS[m.month - 1]}</Table.Td>
                      <Table.Td ta="right">{money(m.expected)}</Table.Td>
                      <Table.Td ta="right">{m.invoices.length ? money(m.invoiced) : '—'}</Table.Td>
                      <Table.Td ta="right">
                        {!m.invoices.length || Math.abs(gap) < 1 ? '—' : `${gap < 0 ? '−' : '+'} ${money(Math.abs(gap))}`}
                      </Table.Td>
                      <Table.Td>
                        {m.state === 'LATER' && unfinished(year, m.month) ? (
                          <Text size="sm" c="dimmed">
                            —
                          </Text>
                        ) : (
                          <Badge variant="light" color={STATES[m.state].color}>
                            {STATES[m.state].label}
                          </Badge>
                        )}
                      </Table.Td>
                    </Table.Tr>
                    {m.invoices.map((i) => (
                      <Table.Tr key={i.id}>
                        <Table.Td colSpan={4} pl="lg" style={{ borderTop: 'none' }}>
                          <Text size="sm">
                            {i.number} · {i.clientName}
                          </Text>
                          <Text size="xs" c="dimmed">
                            du {day(i.issuedOn)}, {money(i.total)} TTC, {payment(i)}
                          </Text>
                        </Table.Td>
                        <Table.Td style={{ borderTop: 'none' }}>
                          {canWrite && (
                            <Select
                              aria-label={`Mois travaillé de la facture ${i.number}`}
                              size="xs"
                              w={150}
                              data={workMonths(i)}
                              value={`${i.work.year}-${i.work.month}`}
                              onChange={(v) => move(i, v)}
                              allowDeselect={false}
                              disabled={setWorkMonth.isPending}
                            />
                          )}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Fragment>
                )
              })}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Card>
      <Text size="xs" c="dimmed">
        Travail HT : jours du calendrier × TJM. Le mois travaillé est déduit de la date de la facture ; s’il est faux,
        change-le ici. {data.seenAt && `Factures lues le ${new Date(data.seenAt).toLocaleDateString('fr-FR')}, à la synchronisation du compte pro.`}
      </Text>
    </Stack>
  )
}
