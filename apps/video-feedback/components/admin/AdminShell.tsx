'use client';

import { AppShell, Button, Container, Group, Title } from '@mantine/core';
import { IconInbox, IconUsers, IconVideo } from '@tabler/icons-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const NAV = [
  { href: '/admin', label: 'Videos', icon: IconVideo },
  { href: '/admin/inbox', label: 'Inbox', icon: IconInbox },
  { href: '/admin/people', label: 'People', icon: IconUsers },
];

const under = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** Videos is the home of the admin: it is lit for any page no other link claims. */
function isActive(path: string, href: string): boolean {
  if (href !== '/admin') return under(path, href);
  return !NAV.some((n) => n.href !== '/admin' && under(path, n.href));
}

/** Header and navigation shared by every admin page. */
export function AdminShell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? '';
  return (
    <AppShell header={{ height: 56 }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Title order={1} size="h4">
            Video feedback admin
          </Title>
          <Group component="nav" gap={4} wrap="nowrap" aria-label="Admin">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(path, href);
              return (
                <Button
                  key={href}
                  component={Link}
                  href={href}
                  variant={active ? 'light' : 'subtle'}
                  leftSection={<Icon size={16} />}
                  aria-current={active ? 'page' : undefined}
                >
                  {label}
                </Button>
              );
            })}
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Main>
        <Container size="lg">{children}</Container>
      </AppShell.Main>
    </AppShell>
  );
}
