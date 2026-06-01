import React from 'react';
import { useAuth } from '@/hooks/useAuth';
import WorkerDashboard from './worker-dashboard';
import MobileWelcome from './mobile-welcome';

export default function HomeScreen() {
  const { session } = useAuth();

  if (!session) {
    return <MobileWelcome />;
  }

  return <WorkerDashboard />;
}
