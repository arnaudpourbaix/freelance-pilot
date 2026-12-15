import {
  ActionIcon,
  Alert,
  Anchor,
  Box,
  Button,
  Center,
  Group,
  Loader,
  Paper,
  Stack,
  Table,
  Text,
  Title,
} from '@mantine/core'
import { MonthPickerInput } from '@mantine/dates'
import { IconArrowLeft, IconPrinter } from '@tabler/icons-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { formatDay, today } from '../../format.ts'
import { MONTHS, decimal, euros, useCra } from '../../finance.ts'
import { Note, Notes } from '../../components/Notes.tsx'
import { useYear } from './useYear.ts'
import './print.css'

const WEEKDAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']

/** Dernier jour du mois (YYYY-MM-DD). */
function endOfMonth(month: string) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

export function CraPage() {
  const missionId = Number(useParams().id)
  const [params, setParams] = useSearchParams()
  const month = /^\d{4}-\d{2}$/.test(params.get('mois') ?? '')
    ? params.get('mois')!
    : today().slice(0, 7)
  const { data: cra, isPending, isError, error } = useCra(missionId, month)
  const [y, m] = month.split('-').map(Number)
  const [, setYear] = useYear()

  return (
    <Stack>
      <Group justify="space-between" className="no-print">
        <Group gap="xs">
          <ActionIcon component={Link} to="/finances/missions" variant="subtle" aria-label="Missions">
            <IconArrowLeft size={18} />
          </ActionIcon>
          <Title order={2}>Compte rendu d’activité</Title>
        </Group>
        <Group gap="xs">
          <MonthPickerInput
            aria-label="Mois"
            valueFormat="MMMM YYYY"
            locale="fr"
            value={`${month}-01`}
            onChange={(v) => v && setParams({ mois: v.slice(0, 7) }, { replace: true })}
            w={170}
          />
          <Button leftSection={<IconPrinter size={16} />} onClick={() => window.print()} disabled={!cra}>
            Imprimer / PDF
          </Button>
        </Group>
      </Group>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : (
        <Paper withBorder p="lg" className="print-sheet">
          <Title order={3} ta="center" mb="md">
            COMPTE RENDU D’ACTIVITÉ
          </Title>
          <Table mb="md" withTableBorder>
            <Table.Tbody>
              <Table.Tr>
                <Table.Th w="25%">Mois</Table.Th>
                <Table.Td>
                  {MONTHS[m - 1]} {y}
                </Table.Td>
                <Table.Th w="25%">Société</Table.Th>
                <Table.Td>{cra.mission.company.name}</Table.Td>
              </Table.Tr>
              <Table.Tr>
                <Table.Th>Intervenant</Table.Th>
                <Table.Td>{cra.consultant ?? ''}</Table.Td>
                <Table.Th>Poste</Table.Th>
                <Table.Td>{cra.mission.role ?? ''}</Table.Td>
              </Table.Tr>
            </Table.Tbody>
          </Table>
          {cra.days.length === 0 ? (
            <Text c="dimmed" ta="center" py="md">
              Aucun jour de mission ce mois-ci.
            </Text>
          ) : (
            <Table withTableBorder withColumnBorders>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Date</Table.Th>
                  <Table.Th w={90} ta="center">
                    Présence
                  </Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {cra.days.map((d) => (
                  <Table.Tr key={d.date}>
                    <Table.Td>
                      {WEEKDAYS[new Date(`${d.date}T00:00:00Z`).getUTCDay()]} {formatDay(d.date)}
                    </Table.Td>
                    <Table.Td ta="center">{decimal(d.presence)}</Table.Td>
                  </Table.Tr>
                ))}
                <Table.Tr>
                  <Table.Th>Total</Table.Th>
                  <Table.Th ta="center">{decimal(cra.total)}</Table.Th>
                </Table.Tr>
              </Table.Tbody>
            </Table>
          )}
          {cra.days.length > 0 && (
            <Text size="sm" c="dimmed" mt="xs" className="no-print">
              {euros(cra.amount)} HT à {euros(cra.mission.tjm)} / jour (non imprimé)
            </Text>
          )}
          <Group grow mt="xl" align="flex-start">
            {[
              ['Client', cra.mission.clientSigner],
              ['Intervenant', cra.consultant],
            ].map(([role, name]) => (
              <Box key={role}>
                <Text fw={600}>{role}</Text>
                <Text size="sm">Date : {formatDay(endOfMonth(month))}</Text>
                <Text size="sm">Nom du signataire : {name ?? ''}</Text>
                <Text size="sm">Signature :</Text>
                <Box h={80} />
              </Box>
            ))}
          </Group>
        </Paper>
      )}
      <Notes className="no-print">
        <Note term="Jours">
          ils se saisissent dans le{' '}
          <Anchor component={Link} to={`/finances/calendrier#mois-${m}`} onClick={() => setYear(y)} size="xs">
            calendrier
          </Anchor>
          .
        </Note>
        <Note term="PDF">choisis « Enregistrer au format PDF » comme imprimante.</Note>
      </Notes>
    </Stack>
  )
}
