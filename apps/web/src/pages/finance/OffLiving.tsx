import { Badge, Group, Text, Tooltip } from '@mantine/core'
import { OFF_LIVING } from './categories.ts'

/** Badge d'une catégorie hors train de vie : payée par l'épargne, hors du revenu nécessaire pour vivre. */
export function OffLivingBadge() {
  return (
    <Tooltip label="Payée par l’épargne : ne compte pas face au revenu nécessaire pour vivre">
      <Badge size="xs" variant="light" color="grape" style={{ flexShrink: 0 }}>
        {OFF_LIVING}
      </Badge>
    </Tooltip>
  )
}

/** Option d'une liste de catégories, marquée si elle est hors train de vie. */
export function CategoryOption({ value, offLiving }: { value: string; offLiving: string[] }) {
  return (
    <Group gap={6} wrap="nowrap" justify="space-between" w="100%">
      <span>{value}</span>
      {offLiving.includes(value) && (
        <Text span size="xs" c="grape">
          {OFF_LIVING}
        </Text>
      )}
    </Group>
  )
}
