'use client';

import { Paper, Stack, Table, Text, Title } from '@mantine/core';
import type { MatrixCell, VersionMatrix } from '@/lib/shares/matrix';
import { T } from '@/lib/testids';
import { notesWords } from './sharing';

/** "done, 3 notes", "started", "started, 1 note". */
export function cellWords(cell: MatrixCell): string {
  if (cell.state === 'done') return `done, ${notesWords(cell.notes)}`;
  return cell.notes > 0 ? `started, ${notesWords(cell.notes)}` : 'started';
}

/**
 * Who has seen which version of a film: a row per person, a column per version. Everyone
 * counts, whether they came by a personal link or the general one. Nothing shows until
 * someone has opened it.
 */
export function VersionMatrixTable({ matrix }: { matrix: VersionMatrix }) {
  if (matrix.rows.length === 0) return null;
  return (
    <Paper withBorder p="md" data-testid={T.adminVersionMatrix}>
      <Stack gap="xs">
        <Title order={3} size="h5">
          Who has seen which version
        </Title>
        <Table.ScrollContainer minWidth={120 + matrix.versions.length * 120}>
          <Table verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Person</Table.Th>
                {matrix.versions.map((v) => (
                  <Table.Th key={v}>v{v}</Table.Th>
                ))}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {matrix.rows.map((row) => (
                <Table.Tr key={row.name} data-testid={T.adminMatrixRow}>
                  <Table.Td>{row.name}</Table.Td>
                  {matrix.versions.map((v) => {
                    const cell = row.cells[v];
                    return (
                      <Table.Td key={v}>
                        {cell ? (
                          <Text size="sm" c={cell.state === 'done' ? 'teal' : undefined}>
                            {cellWords(cell)}
                          </Text>
                        ) : (
                          <Text size="sm" c="dimmed" aria-label="not seen">
                            -
                          </Text>
                        )}
                      </Table.Td>
                    );
                  })}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Stack>
    </Paper>
  );
}
