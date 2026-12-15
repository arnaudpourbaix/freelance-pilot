import {
  Alert,
  Anchor,
  Box,
  Center,
  Group,
  Loader,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../format.ts'
import {
  MONTHS,
  decimal,
  isWorkable,
  nextPresence,
  useCalendar,
  useFinanceMutations,
  useMissions,
  type CalendarDay,
} from '../../finance.ts'
import { useYear } from './useYear.ts'
import { Note, Notes } from '../../components/Notes.tsx'

const WEEKDAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']

/** Couleur de fond d'un jour : travaillé, demi-journée, congé, non ouvré. */
function background(d: CalendarDay) {
  if (d.presence === 1) return 'var(--mantine-color-teal-light)'
  if (d.presence === 0.5) return 'var(--mantine-color-yellow-light)'
  if (d.weekend || d.holiday) return 'var(--mantine-color-gray-light)'
  if (d.missionId) return 'var(--mantine-color-orange-light)'
  return undefined
}

const label = (p: number) => (p === 1 ? '1' : p === 0.5 ? '½' : '')

export function FinanceCalendarPage() {
  const [year] = useYear()
  const { data: days, isPending, isError, error } = useCalendar(year)
  const missions = useMissions().data ?? []
  const { setDay } = useFinanceMutations()
  /** Clic sur un jour de mission : présence suivante (voir nextPresence). */
  const cycle = (d: CalendarDay) =>
    setDay.mutate({ date: d.date, presence: nextPresence(d), year })

  const months = useMemo(() => {
    const rows: CalendarDay[][] = Array.from({ length: 12 }, () => [])
    for (const d of days ?? []) rows[Number(d.date.slice(5, 7)) - 1].push(d)
    return rows
  }, [days])
  const total = (list: CalendarDay[]) => list.reduce((s, d) => s + d.presence, 0)
  /** Congés de l'année : jours ouvrés de mission non travaillés (½ pour une demi-journée), hors fériés. */
  const leave = (days ?? [])
    .filter((d) => d.missionId && !d.weekend && !d.holiday)
    .reduce((s, d) => s + (1 - d.presence), 0)

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Calendrier {year}</Title>
        {days && (
          <Text size="sm">
            <b>{decimal(total(days))}</b> jours travaillés · <b>{decimal(leave)}</b> jours de congé
          </Text>
        )}
      </Group>
      <Notes size="sm">
        <Note>
          Les jours ouvrés des{' '}
          <Anchor component={Link} to="/finances/missions" size="sm">
            missions
          </Anchor>{' '}
          comptent comme travaillés.
        </Note>
        <Note term="Clic sur un jour de mission">travaillé, puis congé, puis demi-journée, puis de nouveau travaillé.</Note>
        <Note term="Week-ends et fériés">ne se travaillent pas ; le lundi de Pentecôte est un jour ouvré.</Note>
      </Notes>
      {!missions.length && (
        <Alert color="blue">
          Aucune mission : ajoute-en une pour remplir le calendrier.{' '}
          <Anchor component={Link} to="/finances/missions">
            Missions
          </Anchor>
        </Alert>
      )}
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <Table.ScrollContainer minWidth={1100}>
          {/* Largeurs fixes : le contenu d'une case (1, ½, vide) ne décale pas les colonnes. */}
          <Table
            withTableBorder
            withColumnBorders
            verticalSpacing={2}
            horizontalSpacing={2}
            style={{ tableLayout: 'fixed' }}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={96}>Mois</Table.Th>
                {Array.from({ length: 31 }, (_, i) => (
                  <Table.Th key={i} ta="center" fz="xs">
                    {i + 1}
                  </Table.Th>
                ))}
                <Table.Th ta="right" fz="xs" w={52}>
                  Jours
                </Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {months.map((list, m) => (
                <Table.Tr key={m} id={`mois-${m + 1}`}>
                  <Table.Td fz="sm" pr="xs">
                    {MONTHS[m]}
                  </Table.Td>
                  {Array.from({ length: 31 }, (_, i) => {
                    const d = list[i]
                    if (!d) return <Table.Td key={i} />
                    const weekday = WEEKDAYS[new Date(`${d.date}T00:00:00Z`).getUTCDay()]
                    const tip = [
                      `${weekday} ${formatDay(d.date)}`,
                      d.holiday,
                      d.weekend || d.holiday ? null : d.missionId ? null : 'Hors mission',
                      d.saved ? 'Saisi à la main' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      <Table.Td key={i} p={0} bg={background(d)}>
                        <Tooltip label={tip} openDelay={300}>
                          <UnstyledButton
                            onClick={() => cycle(d)}
                            disabled={!isWorkable(d)}
                            w="100%"
                            h={28}
                            aria-label={tip}
                            style={{
                              textAlign: 'center',
                              cursor: isWorkable(d) ? 'pointer' : 'default',
                              userSelect: 'none',
                            }}
                          >
                            <Text size="xs" fw={d.saved ? 700 : undefined}>
                              {d.holiday ? 'F' : label(d.presence)}
                            </Text>
                          </UnstyledButton>
                        </Tooltip>
                      </Table.Td>
                    )
                  })}
                  <Table.Td ta="right" fz="sm" fw={600}>
                    {decimal(total(list))}
                  </Table.Td>
                </Table.Tr>
              ))}
              <Table.Tr>
                <Table.Td fw={700}>Total</Table.Td>
                <Table.Td colSpan={31} />
                <Table.Td ta="right" fw={700}>
                  {decimal(total(days))}
                </Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      <Group gap="md">
        {[
          ['teal', 'Travaillé'],
          ['yellow', 'Demi-journée'],
          ['orange', 'Absence (congé)'],
          ['gray', 'Week-end, férié (F)'],
        ].map(([color, text]) => (
          <Group key={color} gap={6}>
            <Box w={14} h={14} bg={`var(--mantine-color-${color}-light)`} bd="1px solid var(--mantine-color-default-border)" />
            <Text size="xs">{text}</Text>
          </Group>
        ))}
        <Text size="xs" c="dimmed">
          En gras : saisi à la main.
        </Text>
      </Group>
    </Stack>
  )
}
