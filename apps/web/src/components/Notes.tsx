import { Text, type MantineSize, type TextProps } from '@mantine/core'
import type { ReactNode } from 'react'

/**
 * Explications en gris, un sujet par ligne (voir Note), avec un léger espace entre les
 * lignes. inline : dans un élément qui n'accepte que du texte, comme la description d'un
 * champ Mantine (un <p>) : tout est en <span>, et la taille et la couleur sont héritées.
 */
export function Notes({
  children,
  size = 'xs',
  inline,
  ...props
}: { children: ReactNode; size?: MantineSize; inline?: boolean } & Omit<TextProps, 'size'>) {
  return (
    <Text
      component={inline ? 'span' : 'div'}
      size={inline ? undefined : size}
      c={inline ? undefined : 'dimmed'}
      inherit={inline}
      display="flex"
      style={{ flexDirection: 'column', gap: '0.35em' }}
      {...props}
    >
      {children}
    </Text>
  )
}

/** Une ligne d'explication : le terme en gras s'il y en a un, puis le texte. */
export function Note({ term, children }: { term?: ReactNode; children: ReactNode }) {
  return (
    <span style={{ display: 'block' }}>
      {term && (
        <>
          <b>{term}</b> :{' '}
        </>
      )}
      {children}
    </span>
  )
}
