import { lazy } from 'react';
import { Route, Routes, Navigate } from 'react-router-dom';

import { ThemeProvider } from '@/context/ThemeProvider';
import { AdminLayout } from './AdminLayout';
import { ProtectedAdmin } from './ProtectedAdmin';
import { LoginPage } from './pages/LoginPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const ProjectEditorPage = lazy(() => import('./pages/ProjectEditorPage').then((m) => ({ default: m.ProjectEditorPage })));
const MediaPage = lazy(() => import('./pages/MediaPage').then((m) => ({ default: m.MediaPage })));
const MessagesPage = lazy(() => import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const ChatInboxPage = lazy(() => import('./pages/ChatInboxPage').then((m) => ({ default: m.ChatInboxPage })));
const ContactsPage = lazy(() => import('./pages/ContactsPage').then((m) => ({ default: m.ContactsPage })));
const ContentPage = lazy(() => import('./pages/ContentPage').then((m) => ({ default: m.ContentPage })));
const AuditPage = lazy(() => import('./pages/AuditPage').then((m) => ({ default: m.AuditPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ContactTestPage = import.meta.env.DEV
  ? lazy(() => import('./pages/ContactTestPage').then((m) => ({ default: m.ContactTestPage })))
  : null;

export const AdminShell = () => (
  <ThemeProvider defaultTheme='dark' storageKey='admin-theme'>
    <Routes>
      <Route path='login' element={<LoginPage />} />
      <Route element={<ProtectedAdmin />}>
        <Route element={<AdminLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path='projects' element={<ProjectsPage />} />
          <Route path='projects/new' element={<ProjectEditorPage />} />
          <Route path='projects/:id' element={<ProjectEditorPage />} />
          <Route path='media' element={<MediaPage />} />
          <Route path='chats' element={<ChatInboxPage />} />
          <Route path='messages' element={<ChatInboxPage />} />
          <Route path='messages/legacy' element={<MessagesPage />} />
          <Route path='contacts' element={<ContactsPage />} />
          <Route path='content' element={<ContentPage />} />
          <Route path='audit' element={<AuditPage />} />
          <Route path='settings' element={<SettingsPage />} />
          {ContactTestPage ? <Route path='contact-test' element={<ContactTestPage />} /> : null}
          <Route path='*' element={<Navigate to='.' replace />} />
        </Route>
      </Route>
      <Route path='*' element={<Navigate to='login' replace />} />
    </Routes>
  </ThemeProvider>
);
