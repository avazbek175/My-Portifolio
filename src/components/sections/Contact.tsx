import { useState, type ElementType } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, Mail, MapPin, Phone, Send } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Reveal } from '@/components/Reveal';
import { SectionHeading } from '@/components/SectionHeading';
import { useSiteContent } from '@/context/ContentContext.hooks';
import { apiFetch } from '@/lib/api';

const contactSchema = z
  .object({
    name: z.string().min(2, 'Please enter your name'),
    email: z.email('Please enter a valid email address'),
    subject: z.string().min(3, 'Please add a subject'),
    message: z.string().min(10, 'Message should be at least 10 characters'),
    phone: z
      .string()
      .trim()
      .refine((value) => !value || /^\+?[0-9][0-9\s()-]{6,20}$/.test(value), {
        message: 'Please enter a valid phone number',
      }),
    smsConsent: z.boolean(),
  })
  .refine((value) => !value.smsConsent || Boolean(value.phone), {
    message: 'Add a phone number if you want SMS updates',
    path: ['phone'],
  });

const newIdempotencyKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

type ContactValues = z.infer<typeof contactSchema>;

export const Contact = () => {
  const { contact: contactInfo, socialLinks } = useSiteContent();
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);

  const details: Array<{
    icon: ElementType;
    label: string;
    value: string;
    href?: string;
  }> = [];

  if (contactInfo.email) {
    details.push({
      icon: Mail,
      label: 'Email',
      value: contactInfo.email,
      href: `mailto:${contactInfo.email}`,
    });
  }
  if (contactInfo.phone) {
    details.push({
      icon: Phone,
      label: 'Phone',
      value: contactInfo.phone,
      href: `tel:${contactInfo.phone.replace(/[^\d+]/g, '')}`,
    });
  }
  if (contactInfo.location) {
    details.push({ icon: MapPin, label: 'Location', value: contactInfo.location });
  }

  const form = useForm<ContactValues>({
    resolver: zodResolver(contactSchema),
    defaultValues: { name: '', email: '', subject: '', message: '', phone: '', smsConsent: false },
    mode: 'onBlur',
  });

  const onSubmit = async (values: ContactValues) => {
    setStatus('idle');
    setErrorMessage(null);
    try {
      await apiFetch('/api/public/contact', {
        method: 'POST',
        body: values,
        headers: { 'x-idempotency-key': idempotencyKey },
      });
      setStatus('success');
      form.reset();
      setIdempotencyKey(newIdempotencyKey());
    } catch (cause) {
      setStatus('error');
      setErrorMessage(cause instanceof Error ? cause.message : 'Unable to send your message');
    }
  };

  return (
    <section id='contact' className='public-section scroll-mt-20'>
      <div className='public-container'>
        <SectionHeading
          eyebrow='Contact'
          title={contactInfo.title}
          description={contactInfo.description}
        />

        <div className='mt-14 grid gap-5 lg:grid-cols-[0.9fr_1.1fr]'>
          <Reveal>
            <div className='public-surface flex h-full flex-col p-6 sm:p-8'>
              <h3 className='font-display text-xl font-bold text-ink'>Reach directly</h3>

              {details.length > 0 ? (
                <ul className='mt-7 space-y-3'>
                  {details.map((detail) => {
                    const Icon = detail.icon;
                    const content = (
                      <span className='flex items-center gap-4 border border-line bg-background p-4'>
                        <span className='flex size-10 shrink-0 items-center justify-center border border-line text-brand-text'>
                          <Icon className='size-4' />
                        </span>
                        <span className='min-w-0'>
                          <span className='block text-[0.65rem] font-bold uppercase tracking-[0.18em] text-ink-muted'>
                            {detail.label}
                          </span>
                          <span className='mt-1 block break-words text-sm font-medium text-ink'>
                            {detail.value}
                          </span>
                        </span>
                      </span>
                    );

                    return (
                      <li key={detail.label}>
                        {detail.href ? (
                          <a href={detail.href} className='block'>
                            {content}
                          </a>
                        ) : (
                          content
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className='mt-7 text-sm text-ink-muted'>
                  Contact details are not available right now. Use the form instead.
                </p>
              )}

              {socialLinks.length > 0 && (
                <div className='mt-auto pt-8'>
                  <p className='text-[0.65rem] font-bold uppercase tracking-[0.18em] text-ink-muted'>
                    Elsewhere
                  </p>
                  <div className='mt-4 flex flex-wrap gap-2'>
                    {socialLinks.map((social) => {
                      const Icon = social.icon;
                      return (
                        <a
                          key={social.label}
                          href={social.link}
                          aria-label={social.label}
                          target='_blank'
                          rel='noreferrer noopener'
                          className='flex size-10 items-center justify-center border border-line text-ink-muted transition-colors hover:border-brand-text hover:text-brand-text'
                        >
                          <Icon className='size-4' />
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </Reveal>

          <Reveal delay={120}>
            <div className='public-surface p-6 sm:p-8'>
              <Form {...form}>
                <form
                  onSubmit={form.handleSubmit(onSubmit)}
                  className='grid grid-cols-1 gap-5 sm:grid-cols-2'
                  noValidate
                >
                  <FormField
                    control={form.control}
                    name='name'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Name</FormLabel>
                        <FormControl>
                          <Input placeholder='Your name' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='email'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input type='email' placeholder='you@example.com' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='phone'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Phone (optional)</FormLabel>
                        <FormControl>
                          <Input type='tel' placeholder='+1 555 000 1234' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='subject'
                    render={({ field }) => (
                      <FormItem className='sm:col-span-2'>
                        <FormLabel>Subject</FormLabel>
                        <FormControl>
                          <Input placeholder='Project inquiry' {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='message'
                    render={({ field }) => (
                      <FormItem className='sm:col-span-2'>
                        <FormLabel>Message</FormLabel>
                        <FormControl>
                          <Textarea
                            rows={6}
                            placeholder='Tell me a little about your project…'
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name='smsConsent'
                    render={({ field }) => (
                      <FormItem className='sm:col-span-2'>
                        <label className='flex cursor-pointer items-start gap-3 text-sm text-ink-muted'>
                          <input
                            type='checkbox'
                            checked={field.value}
                            onChange={(event) => field.onChange(event.target.checked)}
                            onBlur={field.onBlur}
                            className='mt-1 size-4 accent-[color:var(--brand)]'
                          />
                          <span>
                            I agree to receive SMS updates about this enquiry. Optional; email
                            replies work without it.
                          </span>
                        </label>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className='flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center'>
                    <Button
                      type='submit'
                      size='lg'
                      className='public-button public-button-primary w-full sm:w-auto'
                      disabled={form.formState.isSubmitting}
                    >
                      {form.formState.isSubmitting ? 'Sending…' : 'Send message'}
                      <Send className='size-4' />
                    </Button>

                    <div aria-live='polite' className='min-h-5 text-sm'>
                      {status === 'success' && (
                        <span className='inline-flex items-center gap-2 text-brand-text'>
                          <CheckCircle2 className='size-4' />
                          Message sent.
                        </span>
                      )}
                      {status === 'error' && <span className='text-destructive'>{errorMessage}</span>}
                    </div>
                  </div>
                </form>
              </Form>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
