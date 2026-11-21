import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Inbox,
  Link2,
  Mail,
  MessageCircle,
  Paperclip,
  Phone,
  RefreshCw,
  Send,
  Smartphone,
  StickyNote,
  UserRound,
  X,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  EmptyStateBlock,
  FilterSelect,
  Pagination,
  SearchInput,
  SectionCard,
  Skeleton,
  StatCard,
} from '@/admin/components/design';
import { formatRelative } from '@/admin/components/format';
import { ErrorBanner, PageHeader } from '@/admin/components/ui';
import { useToast } from '@/admin/components/toast-context';
import { cn } from '@/lib/utils';
import {
  conversationAttachmentUrl,
  createConversationNote,
  createConversationReply,
  createTelegramToken,
  getConversation,
  getConversationStats,
  getIntegrations,
  listConversations,
  listMedia,
  processOutbox,
  updateConversation,
} from '@/admin/admin-api';
import { useAsync } from '@/admin/hooks/useAsync';
import type {
  ConversationDetail,
  ConversationStatus,
  DeliveryStatus,
  MessageChannel,
} from '@/lib/cms-types';

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const channelLabels: Record<string, string> = {
  web: 'Web',
  email: 'Email',
  telegram: 'Telegram',
  sms: 'SMS',
  system: 'System',
};

const deliveryLabels: Record<DeliveryStatus, string> = {
  pending: 'Queued',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed',
  bounced: 'Bounced',
};

const deliveryClass = (status: DeliveryStatus): string => {
  if (status === 'delivered' || status === 'sent') return 'admin-pill-success';
  if (status === 'pending') return 'admin-pill-warning';
  return 'admin-pill-danger';
};

export const ChatInboxPage = () => {
  const toast = useToast();
  const [statusFilter, setStatusFilter] = useState<'all' | ConversationStatus>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | 'web' | 'email' | 'telegram' | 'sms'>(
    'all',
  );
  const [unreadFilter, setUnreadFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyChannel, setReplyChannel] = useState<MessageChannel>('email');
  const [replyKey, setReplyKey] = useState(newId);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [telegramLink, setTelegramLink] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  const listState = useAsync(
    () =>
      listConversations({
        status: statusFilter === 'all' ? undefined : statusFilter,
        channel: channelFilter === 'all' ? undefined : channelFilter,
        unread:
          unreadFilter === 'all' ? undefined : unreadFilter === 'unread' ? true : false,
        search: search || undefined,
        page,
        pageSize: 20,
      }),
    [statusFilter, channelFilter, unreadFilter, search, page],
  );
  const statsState = useAsync(() => getConversationStats(), []);
  const integrationsState = useAsync(() => getIntegrations(), []);
  const mediaState = useAsync(() => listMedia({ pageSize: 12, sort: 'newest' }), []);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const result = await getConversation(id);
      setDetail(result);
    } catch {
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedId && listState.data?.items.length) {
      setSelectedId(listState.data.items[0]!.id);
    }
  }, [listState.data, selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const refresh = useCallback(() => {
    listState.reload();
    statsState.reload();
    if (selectedId) void loadDetail(selectedId);
  }, [listState, statsState, selectedId, loadDetail]);

  useEffect(() => {
    const handle = window.setInterval(() => {
      void processOutbox().catch(() => undefined);
      listState.reload();
      statsState.reload();
      if (selectedId) void loadDetail(selectedId);
    }, 15000);
    return () => window.clearInterval(handle);
  }, [listState, statsState, selectedId, loadDetail]);

  const configured = useCallback(
    (provider: MessageChannel) =>
      integrationsState.data?.items.find((item) => item.provider === provider)?.configured ?? false,
    [integrationsState.data],
  );

  const availability = useMemo(
    () => ({
      email: Boolean(detail?.visitorEmail) && configured('email'),
      telegram:
        detail?.telegramStatus === 'connected' && Boolean(detail.telegramChatId) && configured('telegram'),
      sms: Boolean(detail?.visitorPhone && detail.smsConsentAt) && configured('sms'),
    }),
    [detail, configured],
  );

  useEffect(() => {
    if (!detail || availability[replyChannel]) return;
    const firstAvailable = (['email', 'telegram', 'sms'] as MessageChannel[]).find(
      (channel) => availability[channel],
    );
    setReplyChannel(firstAvailable ?? 'email');
  }, [detail, availability, replyChannel]);

  const selectConversation = (id: string) => {
    setSelectedId(id);
    setTelegramLink(null);
    setReplyBody('');
    setAttachmentIds([]);
    setReplyKey(newId());
    setDetailsOpen(false);
    const item = listState.data?.items.find((entry) => entry.id === id);
    if (item?.unread) {
      void updateConversation(id, { unread: false })
        .then(() => {
          statsState.reload();
          listState.reload();
        })
        .catch(() => undefined);
    }
  };

  const handleReply = async () => {
    if (!detail || !replyBody.trim() || !availability[replyChannel]) return;
    setSending(true);
    try {
      const result = await createConversationReply(detail.id, {
        channel: replyChannel,
        body: replyBody.trim(),
        idempotencyKey: replyKey,
        attachmentMediaIds: attachmentIds,
      });
      if (result.error) {
        toast.error('Reply was not delivered', result.error);
      } else {
        toast.success('Reply queued for delivery');
      }
      setReplyBody('');
      setAttachmentIds([]);
      setReplyKey(newId());
      refresh();
    } catch (cause) {
      toast.error('Could not save reply', cause instanceof Error ? cause.message : undefined);
    } finally {
      setSending(false);
    }
  };

  const handleNote = async () => {
    if (!detail || !noteBody.trim()) return;
    setSavingNote(true);
    try {
      await createConversationNote(detail.id, noteBody.trim());
      setNoteBody('');
      toast.success('Internal note added');
      await loadDetail(detail.id);
    } catch (cause) {
      toast.error('Could not add note', cause instanceof Error ? cause.message : undefined);
    } finally {
      setSavingNote(false);
    }
  };

  const handleTelegramToken = async () => {
    if (!detail) return;
    try {
      const result = await createTelegramToken(detail.id);
      setTelegramLink(result.url);
      toast.success('Telegram link created', 'Valid for 15 minutes.');
    } catch (cause) {
      toast.error('Could not create Telegram link', cause instanceof Error ? cause.message : undefined);
    }
  };

  const handleArchive = async () => {
    if (!detail) return;
    try {
      await updateConversation(detail.id, { status: 'archived' });
      toast.success('Conversation archived');
      refresh();
    } catch (cause) {
      toast.error('Could not archive conversation', cause instanceof Error ? cause.message : undefined);
    }
  };

  const handleProcessOutbox = async () => {
    try {
      const result = await processOutbox();
      toast.success('Outbox checked', `${result.succeeded} sent · ${result.failed} failed`);
      refresh();
    } catch (cause) {
      toast.error('Could not process outbox', cause instanceof Error ? cause.message : undefined);
    }
  };

  const unreadCount = statsState.data?.unread ?? 0;

  return (
    <div className='space-y-6'>
      <PageHeader
        title='Chat inbox'
        description='Every visitor conversation, reply, and delivery status in one place.'
        actions={
          <Button variant='outline' size='sm' onClick={() => void handleProcessOutbox()}>
            <RefreshCw className='size-4' />
            Process outbox
          </Button>
        }
      />

      <div className='grid gap-4 sm:grid-cols-2 xl:grid-cols-4'>
        <StatCard label='Conversations' value={statsState.data?.total ?? 0} icon={MessageCircle} tone='primary' />
        <StatCard
          label='Unread'
          value={unreadCount}
          icon={Inbox}
          tone={unreadCount > 0 ? 'warning' : 'success'}
        />
        <StatCard label='Open' value={statsState.data?.open ?? 0} icon={Clock3} tone='violet' />
        <StatCard label='Archived' value={statsState.data?.archived ?? 0} icon={Archive} />
      </div>

      <SectionCard className='overflow-hidden'>
        <div className='flex flex-col gap-3 border-b border-border/60 p-4 xl:flex-row xl:items-center'>
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder='Search people or messages…'
            className='xl:max-w-xs'
          />
          <div className='flex flex-wrap gap-2 xl:ml-auto'>
            <FilterSelect
              ariaLabel='Filter by status'
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value as 'all' | ConversationStatus);
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All status' },
                { value: 'open', label: 'Open' },
                { value: 'pending', label: 'Pending' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            <FilterSelect
              ariaLabel='Filter by channel'
              value={channelFilter}
              onChange={(value) => {
                setChannelFilter(value as 'all' | 'web' | 'email' | 'telegram' | 'sms');
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All channels' },
                { value: 'web', label: 'Web' },
                { value: 'email', label: 'Email' },
                { value: 'telegram', label: 'Telegram' },
                { value: 'sms', label: 'SMS' },
              ]}
            />
            <FilterSelect
              ariaLabel='Filter by unread'
              value={unreadFilter}
              onChange={(value) => {
                setUnreadFilter(value as 'all' | 'unread' | 'read');
                setPage(1);
              }}
              options={[
                { value: 'all', label: 'All mail' },
                { value: 'unread', label: 'Unread' },
                { value: 'read', label: 'Read' },
              ]}
            />
          </div>
        </div>

        <ErrorBanner message={listState.error ?? statsState.error ?? integrationsState.error} />

        <div className='grid min-h-[36rem] xl:grid-cols-[20rem_minmax(0,1fr)_18rem]'>
          <div
            className={cn(
              'border-border/60 xl:border-r',
              detail && 'hidden xl:block',
            )}
          >
            {listState.loading && !listState.data ? (
              <div className='space-y-2 p-3'>
                {Array.from({ length: 6 }).map((_, index) => (
                  <Skeleton key={index} className='h-20 rounded-xl' />
                ))}
              </div>
            ) : listState.data?.items.length ? (
              <ul className='divide-y divide-border/50'>
                {listState.data.items.map((item) => (
                  <li key={item.id}>
                    <button
                      type='button'
                      onClick={() => selectConversation(item.id)}
                      className={cn(
                        'w-full px-4 py-3 text-left transition-colors hover:bg-[color:var(--accent)]/50',
                        selectedId === item.id && 'bg-[color:var(--accent)]/70',
                      )}
                    >
                      <span className='flex items-center gap-2'>
                        {item.unread && <span className='size-2 rounded-full bg-primary' />}
                        <span className='min-w-0 flex-1 truncate text-sm font-medium text-foreground'>
                          {item.visitorName}
                        </span>
                        <span className='shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground'>
                          {channelLabels[item.channel]}
                        </span>
                      </span>
                      <span className='mt-1 block truncate text-xs text-foreground/80'>
                        {item.subject}
                      </span>
                      <span className='mt-1 block truncate text-xs text-muted-foreground'>
                        {item.lastMessage || 'No messages yet'}
                      </span>
                      <span className='mt-1 block text-[11px] text-muted-foreground'>
                        {formatRelative(item.lastMessageAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className='p-4'>
                <EmptyStateBlock
                  icon={Inbox}
                  title='No conversations'
                  description='New contact form submissions and connected channels will appear here.'
                />
              </div>
            )}
          </div>

          <div className={cn('min-w-0 border-border/60 xl:border-r', !detail && 'hidden xl:block')}>
            {detailLoading && !detail ? (
              <div className='space-y-3 p-5'>
                <Skeleton className='h-8 w-1/2 rounded-lg' />
                <Skeleton className='h-32 rounded-xl' />
                <Skeleton className='h-24 rounded-xl' />
              </div>
            ) : detail ? (
              <div className='flex h-full min-h-[36rem] flex-col'>
                <div className='flex items-center gap-2 border-b border-border/60 px-4 py-3'>
                  <Button
                    variant='ghost'
                    size='icon-sm'
                    className='xl:hidden'
                    aria-label='Back to conversations'
                    onClick={() => setDetail(null)}
                  >
                    <ArrowLeft className='size-4' />
                  </Button>
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-sm font-semibold text-foreground'>{detail.subject}</p>
                    <p className='truncate text-xs text-muted-foreground'>
                      {detail.visitorName} · {detail.visitorEmail ?? 'No email'}
                    </p>
                  </div>
                  <Button
                    variant='ghost'
                    size='sm'
                    className='xl:hidden'
                    onClick={() => setDetailsOpen((value) => !value)}
                  >
                    Details
                  </Button>
                  <Button variant='ghost' size='icon-sm' title='Archive' onClick={() => void handleArchive()}>
                    <Archive className='size-4' />
                  </Button>
                </div>

                <div className='admin-thread-scroll flex-1 space-y-4 overflow-y-auto p-4'>
                  {detail.messages.length === 0 ? (
                    <p className='py-12 text-center text-sm text-muted-foreground'>
                      No messages in this conversation yet.
                    </p>
                  ) : (
                    detail.messages.map((message) => (
                      <div
                        key={message.id}
                        className={cn(
                          'flex',
                          message.direction === 'outbound' ? 'justify-end' : 'justify-start',
                        )}
                      >
                        <div
                          className={cn(
                            'max-w-[85%] rounded-2xl border px-4 py-3 text-sm sm:max-w-[70%]',
                            message.direction === 'outbound'
                              ? 'border-primary/40 bg-primary/10 text-foreground'
                              : message.direction === 'system'
                                ? 'border-border/40 bg-muted/30 text-muted-foreground'
                                : 'border-border/60 bg-[color:var(--card)] text-foreground',
                          )}
                        >
                          <p className='whitespace-pre-wrap leading-relaxed'>{message.body}</p>
                          {message.attachments.map((attachment) => (
                            <a
                              key={attachment.id}
                              href={conversationAttachmentUrl(detail.id, attachment.id)}
                              className='mt-2 flex items-center gap-2 text-xs text-primary hover:underline'
                            >
                              <Paperclip className='size-3' />
                              {attachment.filename}
                            </a>
                          ))}
                          <div className='mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground'>
                            <span>{channelLabels[message.channel] ?? message.channel}</span>
                            <span>·</span>
                            <span>{formatRelative(message.createdAt)}</span>
                            {message.direction === 'outbound' && (
                              <span
                                className={cn(
                                  'admin-pill',
                                  deliveryClass(message.deliveryStatus),
                                )}
                              >
                                {deliveryLabels[message.deliveryStatus]}
                              </span>
                            )}
                          </div>
                          {message.deliveryError && (
                            <p className='mt-1 text-[11px] text-[color:var(--admin-warning)]'>
                              {message.deliveryError}
                            </p>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className='border-t border-border/60 p-4'>
                  <div className='flex flex-wrap items-center gap-2'>
                    <FilterSelect
                      ariaLabel='Reply channel'
                      value={replyChannel}
                      onChange={(value) => setReplyChannel(value as MessageChannel)}
                      options={[
                        { value: 'email', label: 'Email' },
                        { value: 'telegram', label: 'Telegram' },
                        { value: 'sms', label: 'SMS' },
                      ]}
                      className='h-9'
                    />
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={() => setMediaPickerOpen((value) => !value)}
                      aria-expanded={mediaPickerOpen}
                    >
                      <Paperclip className='size-4' />
                      Attach
                    </Button>
                    <span className='text-[11px] text-muted-foreground'>
                      {channelLabels[replyChannel]} {availability[replyChannel] ? 'available' : 'unavailable'}
                    </span>
                  </div>

                  {mediaPickerOpen && (
                    <div className='mt-3 grid grid-cols-3 gap-2 rounded-xl border border-border/60 p-3 sm:grid-cols-6'>
                      {mediaState.data?.items.length ? (
                        mediaState.data.items.map((item) => (
                          <button
                            key={item.id}
                            type='button'
                            title={item.filename}
                            onClick={() =>
                              setAttachmentIds((current) =>
                                current.includes(item.id)
                                  ? current.filter((id) => id !== item.id)
                                  : current.length < 4
                                    ? [...current, item.id]
                                    : current,
                              )
                            }
                            className={cn(
                              'relative aspect-square overflow-hidden rounded-lg border',
                              attachmentIds.includes(item.id)
                                ? 'border-primary ring-2 ring-primary/40'
                                : 'border-border/60',
                            )}
                          >
                            <img src={item.url} alt={item.filename} className='size-full object-cover' />
                          </button>
                        ))
                      ) : (
                        <p className='col-span-full text-xs text-muted-foreground'>
                          Upload media first to attach it to a reply.
                        </p>
                      )}
                    </div>
                  )}

                  {attachmentIds.length > 0 && (
                    <div className='mt-2 flex flex-wrap gap-2'>
                      {attachmentIds.map((id) => (
                        <span key={id} className='admin-pill'>
                          {mediaState.data?.items.find((item) => item.id === id)?.filename ?? 'Attachment'}
                          <button
                            type='button'
                            aria-label='Remove attachment'
                            onClick={() => setAttachmentIds((current) => current.filter((item) => item !== id))}
                          >
                            <X className='size-3' />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <Textarea
                    value={replyBody}
                    onChange={(event) => setReplyBody(event.target.value)}
                    rows={3}
                    placeholder={
                      availability[replyChannel]
                        ? `Write a ${channelLabels[replyChannel].toLowerCase()} reply…`
                        : 'This channel is not configured or not available for this visitor.'
                    }
                    disabled={!availability[replyChannel]}
                    className='mt-3 resize-none'
                  />
                  <div className='mt-3 flex justify-end'>
                    <Button
                      onClick={() => void handleReply()}
                      disabled={sending || !replyBody.trim() || !availability[replyChannel]}
                    >
                      <Send className='size-4' />
                      {sending ? 'Saving…' : 'Send reply'}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className='flex min-h-[36rem] items-center justify-center p-6 text-center'>
                <div>
                  <MessageCircle className='mx-auto size-8 text-muted-foreground' />
                  <p className='mt-3 text-sm font-medium text-foreground'>Select a conversation</p>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Choose a visitor from the list to read and reply.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div
            className={cn(
              'space-y-4 p-4 xl:block',
              detailsOpen ? 'block' : 'hidden',
            )}
          >
            {detail && (
              <>
                <div className='flex items-center justify-between xl:hidden'>
                  <p className='text-sm font-semibold text-foreground'>Conversation details</p>
                  <Button variant='ghost' size='icon-sm' onClick={() => setDetailsOpen(false)}>
                    <X className='size-4' />
                  </Button>
                </div>

                <div className='admin-detail-card'>
                  <p className='admin-detail-label'>Visitor</p>
                  <p className='mt-1 flex items-center gap-2 text-sm text-foreground'>
                    <UserRound className='size-4 text-muted-foreground' />
                    {detail.visitorName}
                  </p>
                  {detail.visitorEmail && (
                    <p className='mt-2 flex items-center gap-2 break-all text-xs text-muted-foreground'>
                      <Mail className='size-3.5 shrink-0' />
                      {detail.visitorEmail}
                    </p>
                  )}
                  {detail.visitorPhone && (
                    <p className='mt-2 flex items-center gap-2 text-xs text-muted-foreground'>
                      <Phone className='size-3.5' />
                      {detail.visitorPhone}
                    </p>
                  )}
                  <p className='mt-2 text-xs text-muted-foreground'>
                    SMS consent: {detail.smsConsentAt ? 'Granted' : 'Not granted'}
                  </p>
                </div>

                <div className='admin-detail-card'>
                  <p className='admin-detail-label'>Channels</p>
                  {(integrationsState.data?.items ?? []).map((item) => (
                    <div key={item.provider} className='mt-2 flex items-center justify-between gap-2'>
                      <span className='flex items-center gap-2 text-xs text-foreground'>
                        {item.provider === 'telegram' ? (
                          <MessageCircle className='size-3.5' />
                        ) : item.provider === 'sms' ? (
                          <Smartphone className='size-3.5' />
                        ) : (
                          <Mail className='size-3.5' />
                        )}
                        {channelLabels[item.provider]}
                      </span>
                      <span
                        className={cn(
                          'admin-pill',
                          item.configured ? 'admin-pill-success' : 'admin-pill-danger',
                        )}
                      >
                        {item.configured ? 'Ready' : 'Not configured'}
                      </span>
                    </div>
                  ))}
                  {detail.telegramStatus !== 'connected' && (
                    <div className='mt-3'>
                      <Button variant='outline' size='sm' onClick={() => void handleTelegramToken()}>
                        <Link2 className='size-4' />
                        Create Telegram link
                      </Button>
                      {telegramLink && (
                        <a
                          href={telegramLink}
                          target='_blank'
                          rel='noreferrer noopener'
                          className='mt-2 block break-all text-xs text-primary hover:underline'
                        >
                          Open Telegram link
                        </a>
                      )}
                    </div>
                  )}
                </div>

                <div className='admin-detail-card'>
                  <p className='admin-detail-label'>Internal note</p>
                  <Textarea
                    value={noteBody}
                    onChange={(event) => setNoteBody(event.target.value)}
                    rows={3}
                    placeholder='Only admins can see this.'
                    className='mt-2 resize-none'
                  />
                  <Button
                    variant='outline'
                    size='sm'
                    className='mt-2 w-full'
                    onClick={() => void handleNote()}
                    disabled={savingNote || !noteBody.trim()}
                  >
                    <StickyNote className='size-4' />
                    {savingNote ? 'Saving…' : 'Add note'}
                  </Button>
                  {detail.notes.map((note) => (
                    <div key={note.id} className='mt-3 border-t border-border/50 pt-3'>
                      <p className='text-xs leading-relaxed text-foreground'>{note.body}</p>
                      <p className='mt-1 text-[10px] text-muted-foreground'>
                        {note.adminEmail ?? 'Admin'} · {formatRelative(note.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>

                <div className='admin-detail-card'>
                  <p className='admin-detail-label'>Delivery health</p>
                  <p className='mt-2 flex items-center gap-2 text-xs text-muted-foreground'>
                    <CheckCircle2 className='size-3.5' />
                    Status is based on provider events and outbox results only.
                  </p>
                </div>
              </>
            )}
          </div>
        </div>

        <div className='border-t border-border/60 p-4'>
          <Pagination
            page={listState.data?.page ?? page}
            pageSize={listState.data?.pageSize ?? 20}
            total={listState.data?.total ?? 0}
            onPageChange={setPage}
          />
        </div>
      </SectionCard>
    </div>
  );
};
