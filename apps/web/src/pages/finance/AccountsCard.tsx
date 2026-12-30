import { Button, Card, Group, Modal, NumberInput, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import { IconPencil } from '@tabler/icons-react'
import { useState } from 'react'
import { euros, useSaveSavings, type Savings } from '../../finance.ts'
import { ACCOUNTS, ACCOUNT_LABEL, openingsOf, suggestedOf, useSavingsWithPrevious, type Account } from './accounts.ts'

const signed = (v: number) => (v < -0.5 ? `− ${euros(-v)}` : euros(v))

/**
 * Paramètres, Foyer : soldes des comptes du foyer au 1er janvier. Un solde vide reprend le 31
 * décembre projeté de l'année précédente ; la projection est dans la Synthèse annuelle.
 */
export function AccountsCard({ year }: { year: number }) {
  const { savings, prevFlows } = useSavingsWithPrevious(year)
  const [editing, setEditing] = useState(false)
  const phone = useMediaQuery('(max-width: 48em)')
  const data = savings.data
  const openings = data ? openingsOf(data.current, data.previous, prevFlows) : null
  return (
    <Card withBorder>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div>
          <Title order={4}>Comptes du foyer au 1er janvier {year}</Title>
          <Text size="xs" c="dimmed">
            Point de départ de l’épargne constituée : la Synthèse annuelle projette chaque compte jusqu’au 31
            décembre. Les versements mensuels se saisissent avec le foyer.
          </Text>
        </div>
        {data && (
          <Button size="xs" variant="default" leftSection={<IconPencil size={14} />} onClick={() => setEditing(true)}>
            Modifier
          </Button>
        )}
      </Group>
      {savings.isError ? (
        <Text size="sm" c="red" mt="xs">
          {savings.error.message}
        </Text>
      ) : !openings ? (
        <Text size="sm" c="dimmed" mt="xs">
          Chargement…
        </Text>
      ) : (
        <Table mt="xs" fz="sm">
          <Table.Tbody>
            {ACCOUNTS.map((a) => (
              <Table.Tr key={a}>
                <Table.Td>{ACCOUNT_LABEL[a]}</Table.Td>
                <Table.Td ta="right">
                  {openings[a].amount === null ? (
                    <Text span size="sm" c="dimmed">
                      non saisi
                    </Text>
                  ) : (
                    <>
                      {signed(openings[a].amount)}
                      {openings[a].source === 'previous' && (
                        <Text size="xs" c="dimmed">
                          repris du 31 décembre {year - 1} projeté
                        </Text>
                      )}
                    </>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Modal
        opened={editing}
        onClose={() => setEditing(false)}
        title={`Comptes du foyer au 1er janvier ${year}`}
        fullScreen={phone}
      >
        {editing && data && (
          <BalancesForm
            current={data.current}
            suggested={suggestedOf(data.current, data.previous, prevFlows)}
            onClose={() => setEditing(false)}
          />
        )}
      </Modal>
    </Card>
  )
}

function BalancesForm({
  current,
  suggested,
  onClose,
}: {
  current: Savings
  /** Soldes repris du 31 décembre projeté de l'année précédente, si rien n'est saisi. */
  suggested: Record<Account, number | null>
  onClose: () => void
}) {
  const save = useSaveSavings()
  const [d, setD] = useState(current)
  const year = current.year
  return (
    <Stack>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        {ACCOUNTS.map((a) => (
          <NumberInput
            key={a}
            label={ACCOUNT_LABEL[a]}
            description={
              suggested[a] !== null ? `Vide : ${signed(suggested[a])}, le 31 décembre ${year - 1} projeté` : 'Vide : inconnu'
            }
            value={d[a] ?? ''}
            onChange={(v) => setD({ ...d, [a]: v === '' ? null : Math.round(Number(v)) })}
            suffix=" €"
            thousandSeparator=" "
            decimalSeparator=","
            allowDecimal={false}
            allowNegative={a === 'checking'}
          />
        ))}
      </SimpleGrid>
      <Text size="xs" c="dimmed">
        PER : tous les contrats du foyer (versements perso du déclarant et du conjoint, et PER pro).
      </Text>
      <Group justify="flex-end">
        <Button variant="default" onClick={onClose}>
          Annuler
        </Button>
        <Button
          loading={save.isPending}
          onClick={() =>
            save.mutate(d, {
              onSuccess: () => {
                notifications.show({ message: 'Soldes enregistrés' })
                onClose()
              },
              onError: (err) => notifications.show({ color: 'red', message: err.message }),
            })
          }
        >
          Enregistrer
        </Button>
      </Group>
    </Stack>
  )
}
