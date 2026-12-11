'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Properties from '@/components/Properties';
import { useNav } from '@/components/AppShell';
import { useAuth } from '@/contexts/AuthContext';

export default function PropertiesPage() {
  const { openNav } = useNav();
  const { can, loading } = useAuth();
  const router = useRouter();
  const allowed = can('properties.view');
  useEffect(() => { if (!loading && !allowed) router.replace('/'); }, [loading, allowed, router]);
  if (loading || !allowed) return null;
  return <Properties onMenuClick={openNav} />;
}
