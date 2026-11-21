import { useMemo, useState } from 'react';
import { Mail, MessageCircle, Phone, UsersRound } from 'lucide-react';

import {
  EmptyStateBlock,
  SearchInput,
  SectionCard,
  Skeleton,
  StatCard,
} from '@/admin/components/design';
import { formatRelative } from '@/admin/components/format';
import { ErrorBanner, PageHeader } from '@/admin/components/ui';
import { listContacts } from '@/admin/admin-api';
import { useAsync } from '@/admin/hooks/useAsync';

export const ContactsPage = () => {
  const [search, setSearch] = useState('');
  const { data, loading, error } = useAsync(() => listContacts(), []);

  const items = useMemo(() => {
    const query = search.trim().toLowerCase();
    const contacts = data?.items ?? [];
    if (!query) return contacts;
    return contacts.filter(
      (contact) =>
        contact.name.toLowerCase().includes(query) ||
        contact.email.toLowerCase().includes(query) ||
        (contact.phone ?? '').includes(query),
    );
  }, [data, search]);

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Contacts'
        description='Unique visitors derived from real conversations.'
      />

      <div className='grid gap-4 sm:grid-cols-3'>
        <StatCard label='Known contacts' value={data?.items.length ?? 0} icon={UsersRound} tone='primary' />
        <StatCard
          label='With phone'
          value={(data?.items ?? []).filter((item) => item.phone).length}
          icon={Phone}
          tone='violet'
        />
        <StatCard
          label='Telegram linked'
          value={(data?.items ?? []).filter((item) => item.telegramStatus === 'connected').length}
          icon={MessageCircle}
          tone='success'
        />
      </div>

      <SectionCard>
        <div className='border-b border-border/60 p-4'>
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder='Search contacts…'
            className='sm:max-w-sm'
          />
        </div>
        <div className='p-4'>
          <ErrorBanner message={error} />
          {loading && !data ? (
            <div className='space-y-2'>
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className='h-16 rounded-xl' />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyStateBlock
              icon={search ? Mail : UsersRound}
              title={search ? 'No contacts match your search' : 'No contacts yet'}
              description={
                search
                  ? 'Try a different name, email, or phone number.'
                  : 'Contacts are created automatically from visitor conversations.'
              }
            />
          ) : (
            <ul className='grid gap-3 md:grid-cols-2'>
              {items.map((contact) => (
                <li
                  key={contact.email}
                  className='rounded-xl border border-border/60 bg-[color:var(--muted)]/25 p-4'
                >
                  <div className='flex items-start gap-3'>
                    <span className='accent-gradient flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-semibold text-white'>
                      {contact.name.slice(0, 1).toUpperCase() || 'V'}
                    </span>
                    <div className='min-w-0 flex-1'>
                      <p className='truncate text-sm font-medium text-foreground'>{contact.name}</p>
                      <p className='mt-0.5 truncate text-xs text-muted-foreground'>{contact.email}</p>
                      {contact.phone && (
                        <p className='mt-1 text-xs text-muted-foreground'>{contact.phone}</p>
                      )}
                    </div>
                    <span className='admin-pill'>{contact.conversations} chats</span>
                  </div>
                  <div className='mt-4 flex items-center justify-between border-t border-border/50 pt-3 text-[11px] text-muted-foreground'>
                    <span>{contact.telegramStatus === 'connected' ? 'Telegram linked' : 'Telegram not linked'}</span>
                    <span>Active {formatRelative(contact.lastActivityAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>
    </div>
  );
};
